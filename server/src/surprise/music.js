import fs from 'node:fs';
import path from 'node:path';

const EXT = /\.(mp3|m4a|aac|wav|ogg)$/i;

/**
 * 自己的驚喜音樂：把 MP3 放進 NAS 的 data/music 資料夾（docker/family-board/data/music），
 * 就會出現在 LINE「音樂音效」的選項裡，代碼為 mp3:<檔名>。
 */
export class MusicLibrary {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'music');
    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch {}
  }

  list() {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((n) => EXT.test(n) && !n.startsWith('.'))
        .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    } catch {
      return [];
    }
  }

  /** 只接受資料夾裡實際存在的檔名（防路徑穿越） */
  resolve(name) {
    if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null;
    if (!this.list().includes(name)) return null;
    return path.join(this.dir, name);
  }
}
