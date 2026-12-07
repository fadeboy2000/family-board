import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb } from '../src/db.js';
import { SurpriseStore } from '../src/surprise/store.js';
import { SurpriseEngine } from '../src/surprise/engine.js';
import { loadConfig } from '../src/config.js';

const rules = loadConfig({}).rules;

function setup() {
  const db = openMemoryDb();
  const store = new SurpriseStore(db);
  const events = [];
  const pushes = [];
  const hub = { broadcast: (type, data) => events.push({ type, data }) };
  const engine = new SurpriseEngine({
    store,
    hub,
    rules,
    notify: async (u, t) => pushes.push({ u, t }),
  });
  return { db, store, engine, events, pushes };
}

test('依模板建立驚喜，台詞代入主角，孩子頁插在「你的話」之後', () => {
  const { store } = setup();
  const id = store.createDraft({ templateKey: 'birthday', ownerId: 'U1', ownerName: 'Mina', protagonist: '媽媽' });
  store.addChildPage(id, '哥哥');
  const kinds = store.pages(id).map((p) => p.kind);
  assert.deepEqual(kinds, ['preview', 'title', 'montage', 'words', 'child', 'media', 'ending']);
  assert.equal(store.pages(id)[1].text, '今天是媽媽的生日');
});

test('聲音庫：同主題同主角排前面；孩子的錄音不進聲音庫', () => {
  const { store } = setup();
  store.addClip({ purpose: 'title', script: '今天是爸爸的生日', speaker: 'Mina', templateKey: 'birthday', protagonist: '爸爸', file: 'a.m4a' });
  store.addClip({ purpose: 'title', script: '今天是媽媽的生日', speaker: '阿公', templateKey: 'birthday', protagonist: '媽媽', file: 'b.m4a' });
  store.addClip({ purpose: 'child', script: '媽媽我愛你', speaker: '哥哥', file: 'c.m4a' });
  const clips = store.matchingClips({ purpose: 'title', templateKey: 'birthday', protagonist: '媽媽' });
  assert.equal(clips[0].speaker, '阿公');
  assert.equal(store.library().length, 2);
});

test('到點→倒數事件；返回延後 10 分鐘；2 小時沒人按→等下次開電視', async () => {
  const { store, engine, events } = setup();
  const t0 = Date.UTC(2026, 11, 3, 12, 0);
  const id = store.createDraft({ templateKey: 'praise', ownerId: 'U1', ownerName: 'Mina', protagonist: '土土' });
  store.schedule(id, t0);

  await engine.tick(t0 - 1000);
  assert.equal(store.ritual(id).status, 'scheduled');
  await engine.tick(t0);
  assert.equal(store.ritual(id).status, 'due');
  assert.equal(events.at(-1).type, 'surprise');
  assert.deepEqual(engine.pendingForTv(), { id, countdown: 10 });

  assert.equal(engine.snooze(id, t0 + 5000), true);
  assert.equal(engine.pendingForTv(), null);
  await engine.tick(t0 + 5000 + rules.snoozeMs);
  assert.equal(events.at(-1).type, 'surprise');
  assert.ok(engine.pendingForTv());

  await engine.tick(t0 + rules.previewWaitMs + 1);
  assert.equal(store.ritual(id).status, 'waiting_tv');
  assert.equal(engine.tvOn(t0 + 5 * 3600e3), id);
  assert.equal(store.ritual(id).status, 'due');

  assert.equal(engine.begin(id), true);
  assert.equal(engine.finish(id), true);
  assert.equal(store.ritual(id).status, 'played');
});

test('播放前 1 小時提醒「稍後再錄」還沒錄的頁（刻意只顯示文字的不提醒）', async () => {
  const { store, engine, pushes } = setup();
  const t0 = Date.UTC(2026, 11, 3, 12, 0);
  const id = store.createDraft({ templateKey: 'birthday', ownerId: 'U1', ownerName: 'Mina', protagonist: '媽媽' });
  const pages = store.pages(id);
  store.updatePage(pages[0].id, { status: 'done' }); // 預告：只顯示文字
  const kid = store.addChildPage(id, '哥哥');
  store.updatePage(kid, { text: '生日快樂', status: 'later' });
  store.schedule(id, t0);
  await engine.tick(t0 - 3600e3);
  assert.equal(pushes.length, 1);
  assert.match(pushes[0].t, /哥哥的話/);
  assert.doesNotMatch(pushes[0].t, /預告/);
  await engine.tick(t0 - 3000e3);
  assert.equal(pushes.length, 1); // 只提醒一次
});

test('播放資料：沒錄音的頁只有文字；孩子頁帶錄音資訊', () => {
  const { store, engine } = setup();
  const id = store.createDraft({ templateKey: 'birthday', ownerId: 'U1', ownerName: 'Mina', protagonist: '媽媽' });
  const childPage = store.addChildPage(id, '哥哥');
  const clip = store.addClip({ purpose: 'child', speaker: '哥哥', file: 'kid.m4a', durationMs: 4200 });
  store.updatePage(childPage, { text: '媽媽生日快樂', voice_clip_id: clip, status: 'done' });
  const data = engine.playerData(id, { file: (n) => `/f/${n}`, photo: (i) => `/p/${i}` });
  const child = data.pages.find((p) => p.kind === 'child');
  assert.equal(child.voice.url, '/f/kid.m4a');
  assert.equal(child.voice.durationMs, 4200);
  const title = data.pages.find((p) => p.kind === 'title');
  assert.equal(title.voice, null);
  assert.equal(title.text, '今天是媽媽的生日');
});
