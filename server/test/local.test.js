import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalSource } from '../src/photos/local.js';

test('HEIC 用 Synology 縮圖；沒有縮圖的 HEIC 略過；JPG 有縮圖時優先用縮圖', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-'));
  const write = (p, c = 'x') => {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), c);
  };
  write('IMG_0001.HEIC');
  write('@eaDir/IMG_0001.HEIC/SYNOPHOTO_THUMB_XL.jpg');
  write('IMG_0002.HEIC'); // 沒縮圖
  write('a.jpg');
  write('b.jpg');
  write('@eaDir/b.jpg/SYNOPHOTO_THUMB_XL.jpg');

  const src = new LocalSource(dir);
  const refs = [];
  for await (const p of src.list()) refs.push(p.ref);
  assert.deepEqual(refs.sort(), ['IMG_0001.HEIC', 'a.jpg', 'b.jpg']);
  assert.equal(src.skippedHeic, 1);
  assert.match(await src.imageFile('IMG_0001.HEIC'), /SYNOPHOTO_THUMB_XL\.jpg$/);
  assert.match(await src.imageFile('b.jpg'), /@eaDir\/b\.jpg\/SYNOPHOTO_THUMB_XL\.jpg$/);
  assert.match(await src.imageFile('a.jpg'), /a\.jpg$/);
  assert.equal(await src.imageFile('../etc/passwd'), null);
});
