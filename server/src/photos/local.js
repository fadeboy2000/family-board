import fs from 'node:fs';
import path from 'node:path';
import { readTakenAt, readHeicTakenAt } from './exif.js';

const IMAGE = /\.(jpe?g|png|webp|heic|heif)$/i;
const NEEDS_THUMB = /\.(heic|heif)$/i; // 電視的瀏覽器不能顯示 HEIC，只能用縮圖
const SKIP_DIR = /^(@eaDir|#recycle|\.)/; // Synology 縮圖與資源回收筒

/**
 * Synology 會在 @eaDir/<檔名>/ 放 JPG 縮圖（Synology Photos 或檔案索引建立）。
 * XL 約 1280px，夠電視用，檔案比 iPhone 原圖小很多，盒子播放比較順。
 */
function synoThumb(full) {
  const dir = path.join(path.dirname(full), '@eaDir', path.basename(full));
  for (const name of ['SYNOPHOTO_THUMB_XL.jpg', 'SYNOPHOTO_THUMB_M.jpg']) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 直接讀掛進容器的相簿資料夾（開發或不用 Synology Photos API 時） */
export class LocalSource {
  constructor(dir) {
    this.name = 'local';
    this.dir = path.resolve(dir);
    this.skippedHeic = 0;
  }

  async *list() {
    this.skippedHeic = 0;
    const self = this;
    const walk = function* (dir, root) {
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (SKIP_DIR.test(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) yield* walk(full, root);
        else if (IMAGE.test(e.name)) {
          const heic = NEEDS_THUMB.test(e.name);
          if (heic && !synoThumb(full)) {
            self.skippedHeic++; // 還沒有縮圖的 HEIC 先略過，下次同步再看
            continue;
          }
          const rel = path.relative(root, full).split(path.sep).join('/');
          const known = self.known?.get(rel);
          const takenAt = known ?? ((heic ? readHeicTakenAt(full) : readTakenAt(full)) ?? fs.statSync(full).mtimeMs);
          yield { ref: rel, takenAt, place: null, people: [], album: rel.split('/')[0] };
        }
      }
    };
    yield* walk(this.dir, this.dir);
    if (this.skippedHeic) console.warn(`[photos] ${this.skippedHeic} 張 HEIC 還沒有 Synology 縮圖，暫時略過`);
  }

  async imageFile(ref) {
    const full = path.resolve(this.dir, ref);
    if (!full.startsWith(this.dir + path.sep) || !fs.existsSync(full)) return null;
    return synoThumb(full) || (NEEDS_THUMB.test(full) ? null : full);
  }
}
