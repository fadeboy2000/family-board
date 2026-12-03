import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/mpeg': '.mp3',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
};

/** 家人傳來的照片、錄音、影片存在 DATA_DIR/media，只在區網內提供給電視 */
export class MediaStore {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'media');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  save(buffer, contentType, prefix = 'm') {
    const ext = EXT[(contentType || '').split(';')[0].trim()] || '.bin';
    const name = `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(this.dir, name), buffer);
    return name;
  }

  /** 防止路徑穿越：只接受單一檔名 */
  resolve(name) {
    if (!/^[\w.-]+$/.test(name)) return null;
    const p = path.join(this.dir, name);
    return fs.existsSync(p) ? p : null;
  }

  remove(name) {
    const p = this.resolve(name);
    if (p) fs.rmSync(p, { force: true });
  }
}
