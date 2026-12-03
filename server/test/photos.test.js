import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb } from '../src/db.js';
import { PhotoService } from '../src/photos/service.js';
import { parseExifDate } from '../src/photos/exif.js';
import { taipeiToMs } from '../src/time.js';

function fakeSource(items) {
  return {
    name: 'fake',
    async *list() {
      yield* items;
    },
    async imageFile(ref) {
      return `/tmp/${ref}`;
    },
  };
}

const now = taipeiToMs(2026, 12, 3, 9, 0);
const items = [
  { ref: 'a', takenAt: taipeiToMs(2021, 12, 3, 10, 0), people: ['哥哥'], place: '宜蘭' },
  { ref: 'b', takenAt: taipeiToMs(2023, 12, 3, 18, 0), people: ['哥哥', '土土'] },
  { ref: 'c', takenAt: taipeiToMs(2024, 5, 1, 12, 0), people: ['媽媽'] },
  { ref: 'd', takenAt: taipeiToMs(2026, 12, 3, 8, 0), people: [] }, // 今年今天，不算那年今日
];

test('同步索引後，奇數輪優先播那年今日並標示幾年前', async () => {
  const s = new PhotoService(openMemoryDb(), fakeSource(items));
  assert.equal(await s.sync(), 4);
  const p = await s.next({ now });
  assert.equal(p.theme, '那年今日');
  assert.ok(['fake:a', 'fake:b'].includes(p.id));
  assert.ok([3, 5].includes(p.yearsAgo));
});

test('#不要這張：最近播過的可移出輪播，之後不再出現', async () => {
  const s = new PhotoService(openMemoryDb(), fakeSource(items));
  await s.sync();
  for (let i = 0; i < 4; i++) await s.next({ now });
  const recent = s.recent(5);
  assert.equal(recent.length, 4);
  assert.equal(s.exclude(recent[0].id), true);
  for (let i = 0; i < 10; i++) assert.notEqual((await s.next({ now })).id, recent[0].id);
});

test('依人物找照片（驚喜蒙太奇）', async () => {
  const s = new PhotoService(openMemoryDb(), fakeSource(items));
  await s.sync();
  assert.equal(s.byPerson('哥哥').length, 2);
});

test('EXIF 拍攝時間（視為台灣時間）', () => {
  // 最小 JPEG：SOI + APP1(Exif, IFD0 含 DateTime)
  const date = Buffer.from('2019:08:15 14:30:00\0', 'latin1');
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + date.length);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0132, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(date.length, 14);
  tiff.writeUInt32LE(26, 18);
  date.copy(tiff, 26);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(app1.length + 2);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xda])]);
  assert.equal(parseExifDate(jpeg), taipeiToMs(2019, 8, 15, 14, 30));
});
