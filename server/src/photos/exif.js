import fs from 'node:fs';

/**
 * 從 JPEG 讀拍攝時間（EXIF DateTimeOriginal 0x9003，退而求其次 DateTime 0x0132）。
 * 只讀檔案前 256KB；讀不到回傳 null。EXIF 時間沒有時區，視為台灣時間。
 */
export function readTakenAt(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return parseExifDate(buf.subarray(0, n));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export function parseExifDate(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let off = 2;
  while (off + 4 < buf.length) {
    if (buf[off] !== 0xff) return null;
    const marker = buf[off + 1];
    const len = buf.readUInt16BE(off + 2);
    if (marker === 0xe1 && buf.toString('latin1', off + 4, off + 10) === 'Exif\0\0') {
      return parseTiff(buf.subarray(off + 10, off + 2 + len));
    }
    if (marker === 0xda) return null; // 影像資料開始，沒有 EXIF
    off += 2 + len;
  }
  return null;
}

function parseTiff(t) {
  if (t.length < 8) return null;
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const readIfd = (o) => {
    const out = {};
    if (o + 2 > t.length) return out;
    const count = u16(o);
    for (let i = 0; i < count; i++) {
      const e = o + 2 + i * 12;
      if (e + 12 > t.length) break;
      out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), value: u32(e + 8), pos: e + 8 };
    }
    return out;
  };
  const str = (entry) => {
    if (!entry || entry.type !== 2) return null;
    const start = entry.count > 4 ? entry.value : entry.pos;
    return t.toString('latin1', start, start + entry.count).replace(/\0.*$/, '');
  };
  const ifd0 = readIfd(u32(4));
  let date = null;
  if (ifd0[0x8769]) date = str(readIfd(ifd0[0x8769].value)[0x9003]);
  if (!date) date = str(ifd0[0x0132]);
  const m = date && date.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]);
}

/**
 * HEIC（iPhone）的拍攝時間：EXIF 區塊包在 HEIF 容器裡，
 * 在檔案前 256KB 找「Exif\0\0」後的 TIFF 資料來解析；找不到回傳 null。
 */
export function readHeicTakenAt(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024); // iPhone 的 EXIF 通常在檔案前段
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const b = buf.subarray(0, n);
    let i = b.indexOf('Exif\0\0', 0, 'latin1');
    while (i >= 0) {
      const t = b.subarray(i + 6);
      const head = t.toString('latin1', 0, 4);
      if (head === 'MM\0*' || head === 'II*\0') return parseTiff(t);
      i = b.indexOf('Exif\0\0', i + 1, 'latin1');
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
