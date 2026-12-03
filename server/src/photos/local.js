import fs from 'node:fs';
import path from 'node:path';
import { readTakenAt } from './exif.js';

const IMAGE = /\.(jpe?g|png|webp)$/i;
const SKIP_DIR = /^(@eaDir|#recycle|\.)/; // Synology 縮圖與資源回收筒

/** 直接讀掛進容器的相簿資料夾（開發或不用 Synology Photos API 時） */
export class LocalSource {
  constructor(dir) {
    this.name = 'local';
    this.dir = path.resolve(dir);
  }

  async *list() {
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
          const rel = path.relative(root, full).split(path.sep).join('/');
          const takenAt = readTakenAt(full) ?? fs.statSync(full).mtimeMs;
          yield { ref: rel, takenAt, place: null, people: [], album: rel.split('/')[0] };
        }
      }
    };
    yield* walk(this.dir, this.dir);
  }

  async imageFile(ref) {
    const full = path.resolve(this.dir, ref);
    if (!full.startsWith(this.dir + path.sep) || !fs.existsSync(full)) return null;
    return full;
  }
}
