import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb } from '../src/db.js';
import { Messages } from '../src/messages.js';
import { loadConfig } from '../src/config.js';
import { parseWhen, taipeiToMs, monthDay } from '../src/time.js';
import { parseCwa } from '../src/weather.js';

const rules = loadConfig({}).rules;

test('看板只顯示最近 4 則、24 小時內，置頂另外列出', () => {
  const m = new Messages(openMemoryDb(), rules);
  const now = Date.now();
  m.add({ sender: 'Mina', kind: 'text', text: '太舊', now: now - 25 * 3600e3 });
  for (let i = 1; i <= 5; i++) m.add({ sender: 'Mina', kind: 'text', text: `第${i}則`, now: now - (10 - i) * 60e3 });
  m.add({ sender: '老婆', kind: 'text', text: '週六回外婆家', pinned: true, now: now - 48 * 3600e3 });
  const { pinned, recent } = m.forBoard(now);
  assert.equal(pinned.length, 1);
  assert.deepEqual(recent.map((x) => x.text), ['第5則', '第4則', '第3則', '第2則']);
});

test('LINE 收回與撤回按鈕都會撤下；只能撤自己的', () => {
  const m = new Messages(openMemoryDb(), rules);
  const a = m.add({ lineMessageId: 'L1', sender: 'Mina', kind: 'text', text: 'a' });
  const b = m.add({ lineMessageId: 'L2', sender: '老婆', kind: 'text', text: 'b' });
  assert.equal(m.removeByLineId('L1'), true);
  assert.equal(m.remove(b, 'Mina'), false);
  assert.equal(m.remove(b, '老婆'), true);
  assert.equal(m.forBoard().recent.length, 0);
  assert.ok(a);
});

test('解析 LINE 打的時間', () => {
  const now = taipeiToMs(2026, 12, 3, 15, 0);
  assert.equal(parseWhen('2 小時後', now), now + 2 * 3600e3);
  assert.equal(parseWhen('30分鐘後', now), now + 30 * 60e3);
  assert.equal(parseWhen('今晚 8 點', now), taipeiToMs(2026, 12, 3, 20, 0));
  assert.equal(parseWhen('今天 20:30', now), taipeiToMs(2026, 12, 3, 20, 30));
  assert.equal(parseWhen('明天早上7點半', now), taipeiToMs(2026, 12, 4, 7, 30));
  assert.equal(parseWhen('12/5 20:00', now), taipeiToMs(2026, 12, 5, 20, 0));
  assert.equal(parseWhen('10:00', now), taipeiToMs(2026, 12, 4, 10, 0));
  assert.equal(parseWhen('下午3點', taipeiToMs(2026, 12, 3, 9, 0)), taipeiToMs(2026, 12, 3, 15, 0));
  assert.equal(parseWhen('隨便', now), null);
});

test('那年今日用台灣日期', () => {
  // UTC 12/2 17:00 = 台灣 12/3 01:00
  assert.equal(monthDay(Date.UTC(2020, 11, 2, 17, 0)), '12-03');
});

test('天氣解析與提示', () => {
  const w = parseCwa(
    {
      records: {
        location: [
          {
            locationName: '臺北市',
            weatherElement: [
              { elementName: 'Wx', time: [{ parameter: { parameterName: '短暫雨' } }] },
              { elementName: 'PoP', time: [{ parameter: { parameterName: '70' } }] },
              { elementName: 'MinT', time: [{ parameter: { parameterName: '15' } }] },
              { elementName: 'MaxT', time: [{ parameter: { parameterName: '19' } }] },
            ],
          },
        ],
      },
    },
    '臺北市',
  );
  assert.equal(w.summary, '短暫雨');
  assert.match(w.hint, /帶傘/);
  assert.match(w.hint, /轉涼/);
});
