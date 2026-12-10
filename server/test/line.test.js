import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openMemoryDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { Messages } from '../src/messages.js';
import { MediaStore } from '../src/media.js';
import { SurpriseStore } from '../src/surprise/store.js';
import { SurpriseEngine } from '../src/surprise/engine.js';
import { MusicLibrary } from '../src/surprise/music.js';
import { Sessions } from '../src/line/sessions.js';
import { Bot } from '../src/line/bot.js';
import { LineClient } from '../src/line/client.js';
import { libraryPage } from '../src/line/libraryPage.js';
import { signer } from '../src/sign.js';

const MINA = 'U_mina';
const WIFE = 'U_wife';

function setup() {
  const config = loadConfig({
    LINE_FAMILY: `Mina:${MINA},老婆:${WIFE}`,
    FAMILY_MEMBERS: 'Mina,老婆,哥哥,土土,阿公,阿嬤',
    FAMILY_CHILDREN: '哥哥,土土',
    PUBLIC_BASE_URL: 'https://board.example.com',
  });
  const db = openMemoryDb();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-'));
  const ctx = {
    config,
    db,
    messages: new Messages(db, config.rules),
    media: new MediaStore(dataDir),
    store: new SurpriseStore(db),
    sessions: new Sessions(db),
    sign: signer('t'),
    photos: null,
    music: new MusicLibrary(dataDir),
  };
  ctx.engine = new SurpriseEngine({ store: ctx.store, rules: config.rules, music: ctx.music });
  const replies = [];
  const pushes = [];
  const client = {
    reply: async (token, msgs) => replies.push(msgs),
    push: async (to, msgs) => pushes.push({ to, msgs }),
    content: async () => ({ buffer: Buffer.from('fake'), contentType: 'audio/m4a' }),
  };
  const bot = new Bot(ctx, client);
  let n = 0;
  const say = async (userId, msg) => {
    const ev = typeof msg === 'string'
      ? { type: 'message', message: { type: 'text', id: `m${++n}`, text: msg } }
      : msg.postback
        ? { type: 'postback', postback: { data: msg.postback } }
        : { type: 'message', message: { id: `m${++n}`, ...msg } };
    await bot.handle({ ...ev, replyToken: 'r', source: { userId } });
    return replies.at(-1);
  };
  const last = () => replies.at(-1)?.at(-1);
  const quick = () => last()?.quickReply?.items.map((i) => i.action) || [];
  return { ctx, say, last, quick, pushes };
}

test('留言上看板，回覆附撤回按鈕；撤回後消失', async () => {
  const { ctx, say, quick } = setup();
  await say(MINA, '晚餐我買便當');
  assert.equal(ctx.messages.forBoard().recent.length, 1);
  const retract = quick().find((a) => a.label === '撤回');
  await say(MINA, { postback: retract.data });
  assert.equal(ctx.messages.forBoard().recent.length, 0);
});

test('陌生人不會上看板，#我是誰 回傳 ID', async () => {
  const { ctx, say, last } = setup();
  await say('U_stranger', '你好');
  assert.equal(ctx.messages.forBoard().recent.length, 0);
  await say('U_stranger', '#我是誰');
  assert.equal(last().text, 'U_stranger');
});

test('LINE 收回事件同步撤下', async () => {
  const { ctx, say } = setup();
  await say(MINA, '傳錯了');
  const msg = ctx.messages.forBoard().recent[0];
  await ctx.bot?.handle;
  const bot = new Bot(ctx, { reply: async () => {}, push: async () => {}, content: async () => ({}) });
  await bot.handle({ type: 'unsend', source: { userId: MINA }, unsend: { messageId: msg.line_message_id } });
  assert.equal(ctx.messages.forBoard().recent.length, 0);
});

test('驚喜完整流程：每頁先確認文字→選聲音→總覽確認→排程；之後可修改', async () => {
  const { ctx, say, last, quick } = setup();
  // 聲音庫裡已有阿公錄的標題，台詞和模板不同
  ctx.store.addClip({ purpose: 'title', script: '今天是老婆大人的生日', speaker: '阿公', templateKey: 'birthday', protagonist: '老婆', file: 'old.m4a' });

  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  await say(MINA, { postback: 'f=flow&v=classic' });
  await say(MINA, '生日');
  await say(MINA, '老婆');
  await say(MINA, '2 小時後');
  await say(MINA, '哥哥');
  await say(MINA, '好了');

  // 預告：先看到畫面文字，打字改掉，再確認
  assert.match(last().text, /【預告】畫面會顯示：\n「有一份給老婆的驚喜，按 OK 開始」/);
  await say(MINA, '老婆，有一份神秘禮物');
  assert.match(last().text, /已改好[\s\S]*「老婆，有一份神秘禮物」/);
  await say(MINA, { postback: 'f=textok' });
  assert.match(last().text, /畫面文字：「老婆，有一份神秘禮物」/);
  await say(MINA, { postback: 'f=new' });
  await say(MINA, '阿嬤');
  assert.match(last().text, /請阿嬤念：「老婆，有一份神秘禮物」/);
  await say(MINA, { type: 'audio', duration: 3200 });
  await say(MINA, { postback: 'f=use' });

  // 標題：選聲音庫錄音 → 畫面文字跟著改成錄音台詞
  assert.match(last().text, /【標題】畫面會顯示/);
  await say(MINA, { postback: 'f=textok' });
  const clipBtn = quick().find((a) => a.label.startsWith('阿公'));
  await say(MINA, { postback: clipBtn.data });
  assert.match(last().text, /畫面文字也改成錄音的台詞：「今天是老婆大人的生日」/);

  // 照片 → 你的話 → 錄音前改文字
  await say(MINA, '下一步');
  await say(MINA, '老婆辛苦了');
  assert.match(last().text, /請Mina念：「老婆辛苦了」/);
  await say(MINA, { postback: 'f=edittext' });
  await say(MINA, '老婆辛苦了，生日快樂');
  await say(MINA, { postback: 'f=skip' });

  // 孩子的話：稍後再錄
  await say(MINA, { postback: `f=who&v=${encodeURIComponent('哥哥')}` });
  await say(MINA, '媽媽我愛你');
  await say(MINA, { postback: 'f=later' });

  // 錄音或影片略過；結尾確認文字、不錄
  await say(MINA, { postback: 'f=skip' });
  await say(MINA, { postback: 'f=textok' });
  await say(MINA, { postback: 'f=skip' });

  // 總覽：每頁文字與錄音
  const review = last().text;
  assert.match(review, /請確認每一頁的內容/);
  assert.match(review, /1\. 預告：「老婆，有一份神秘禮物」🎙阿嬤/);
  assert.match(review, /2\. 標題：「今天是老婆大人的生日」🎙阿公/);
  assert.match(review, /你的話：「老婆辛苦了，生日快樂」（只顯示文字）/);
  assert.match(review, /哥哥的話：「媽媽我愛你」🎙稍後再錄/);
  await say(MINA, { postback: 'f=confirm' });
  assert.match(last().text, /設定完成/);
  assert.match(last().text, /https:\/\/board\.example\.com\/m\//);
  const r = ctx.store.upcomingFor(MINA)[0];
  assert.equal(r.status, 'scheduled');

  // 排好之後修改：補錄哥哥的話、改時間
  await say(MINA, '#驚喜');
  const edit = quick().find((a) => a.label.startsWith('修改'));
  await say(MINA, { postback: edit.data });
  const kidBtn = quick().find((a) => a.label.includes('哥哥的話'));
  await say(MINA, { postback: kidBtn.data });
  assert.match(last().text, /目前：「媽媽我愛你」/);
  await say(MINA, { postback: 'f=textok' });
  assert.match(last().text, /請找哥哥錄：「媽媽我愛你」/);
  await say(MINA, { type: 'audio', duration: 5000 });
  await say(MINA, { postback: 'f=use' });
  assert.match(last().text, /哥哥的話：「媽媽我愛你」🎙哥哥/);
  await say(MINA, { postback: 'f=edittime' });
  await say(MINA, '5 小時後');
  assert.match(last().text, /好的，改成[\s\S]*請確認每一頁/);
  await say(MINA, { postback: 'f=confirm' });
  assert.match(last().text, /設定完成/);
  assert.doesNotMatch(last().text, /哥哥的話/);
});

test('修改已錄好的頁：可以保留原本錄音', async () => {
  const { ctx, say, last, quick } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  await say(MINA, { postback: 'f=flow&v=classic' });
  await say(MINA, '表揚');
  await say(MINA, '土土');
  await say(MINA, '3 小時後');
  await say(MINA, '都不用');
  await say(MINA, { postback: 'f=textok' });
  await say(MINA, { postback: 'f=new' });
  await say(MINA, 'Mina');
  await say(MINA, { type: 'audio', duration: 2000 });
  await say(MINA, { postback: 'f=use' });
  await say(MINA, { postback: 'f=droppage' }); // 標題拿掉
  await say(MINA, '下一步');
  await say(MINA, { postback: 'f=skip' }); // 你的話略過
  await say(MINA, { postback: 'f=skip' }); // 媒體略過
  await say(MINA, { postback: 'f=textok' });
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /2\. 標題：（拿掉了）/);
  const first = quick().find((a) => a.label.startsWith('改第1頁'));
  await say(MINA, { postback: first.data });
  await say(MINA, { postback: 'f=textok' });
  const keep = quick().find((a) => a.label === '保留原本錄音');
  assert.ok(keep);
  await say(MINA, { postback: keep.data });
  assert.match(last().text, /1\. 預告：「.*」🎙Mina/);
  assert.ok(ctx);
});

test('邀請另一半寫一頁：推播給老婆，她的回覆成為一頁，不出現在 Mina 的流程', async () => {
  const { ctx, say, last, pushes } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  await say(MINA, { postback: 'f=flow&v=classic' });
  await say(MINA, '表揚');
  await say(MINA, '哥哥');
  await say(MINA, '3 小時後');
  await say(MINA, '都不用');
  await say(MINA, { postback: 'f=textok' });
  await say(MINA, { postback: 'f=skip' }); // 預告不錄
  await say(MINA, { postback: 'f=textok' });
  await say(MINA, { postback: 'f=skip' }); // 標題不錄
  await say(MINA, '下一步');
  await say(MINA, { postback: 'f=invite' });
  assert.equal(pushes[0].to, WIFE);
  assert.match(last().text, /已邀請老婆/);

  await say(WIFE, '哥哥你好棒');
  assert.match(last().text, /請老婆念/);
  await say(WIFE, { postback: 'f=skip' });
  assert.match(last().text, /謝謝/);

  await say(MINA, '我也覺得你很棒');
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /錄音或影片/); // 沒有跳到老婆那頁
  const r = ctx.store.ritual(ctx.sessions.get(MINA).ritualId);
  const words = ctx.store.pages(r.id).filter((p) => p.kind === 'words');
  assert.deepEqual(words.map((w) => w.text).sort(), ['我也覺得你很棒', '哥哥你好棒'].sort());
});

test('今天已經過了的時間會提示改說明天', async () => {
  const { say, last } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  await say(MINA, { postback: 'f=flow&v=classic' });
  await say(MINA, '生日');
  await say(MINA, '老婆');
  await say(MINA, '今天 00:01');
  assert.match(last().text, /今天已經過了/);
});

test('#看板 列出自己的留言與驚喜，可撤回與取消', async () => {
  const { say, last } = setup();
  await say(MINA, '第一則');
  await say(MINA, '#置頂 週六回外婆家');
  await say(MINA, '#看板');
  assert.match(last().text, /第一則/);
  assert.match(last().text, /📌 週六回外婆家/);
  assert.equal(last().quickReply.items.length, 2);
});

test('LINE 簽章驗證', () => {
  const c = new LineClient({ channelSecret: 'secret', accessToken: 'x' });
  const body = Buffer.from('{"events":[]}');
  const sig = crypto.createHmac('sha256', 'secret').update(body).digest('base64');
  assert.equal(c.verifySignature(body, sig), true);
  assert.equal(c.verifySignature(body, 'bad'), false);
});

test('聲音庫頁產生正確的表單網址', () => {
  const html = libraryPage([{ id: 3, purpose: 'title', script: '今天', speaker: '阿公', created_at: Date.now() }], ['阿公'], 'SIG');
  assert.match(html, /action="\.\/SIG\/clip\/3"/);
  assert.match(html, /src="\.\/SIG\/audio\/3"/);
});

test('快速驚喜：主題→主角→時間→一句話→要不要錄→總覽，其他頁自動配好', async () => {
  const { ctx, say, last, quick } = setup();
  await say(MINA, '#驚喜');
  assert.match(last().text, /快速驚喜[\s\S]*完整流程/);
  await say(MINA, { postback: 'f=mode&v=quick' });
  await say(MINA, '加油');
  await say(MINA, '哥哥');
  await say(MINA, '2 小時後');
  assert.match(last().text, /想對哥哥說的一句話/);
  await say(MINA, '考試加油，你最棒');
  assert.match(last().text, /要不要也錄成你的聲音/);
  await say(MINA, { postback: 'f=rec&v=yes' });
  assert.match(last().text, /請Mina念：「考試加油，你最棒」/);
  await say(MINA, { type: 'audio', duration: 2500 });
  await say(MINA, { postback: 'f=use' });
  const review = last().text;
  assert.match(review, /⚡ 快速驚喜/);
  assert.match(review, /標題：「哥哥，加油！」（只顯示文字）/);
  assert.match(review, /你的話：「考試加油，你最棒」🎙Mina/);
  assert.match(review, /🎵輕快節奏/); // 加油主題的預設音樂
  assert.ok(quick().some((a) => a.label === '改特效或音樂'));
  await say(MINA, { postback: 'f=confirm' });
  assert.match(last().text, /設定完成！⚡ 快速驚喜/);
  assert.doesNotMatch(last().text, /還沒錄音/);
  assert.equal(ctx.store.upcomingFor(MINA)[0].flow, 'quick');
});

test('改特效：選頁→選項目→選效果；音樂可整份套用同一首、可選 NAS 的 MP3', async () => {
  const { ctx, say, last, quick } = setup();
  fs.writeFileSync(path.join(ctx.music.dir, '我們的歌.mp3'), 'x');
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=quick' });
  await say(MINA, '生日');
  await say(MINA, '老婆');
  await say(MINA, '2 小時後');
  await say(MINA, '生日快樂');
  await say(MINA, { postback: 'f=rec&v=no' });
  await say(MINA, { postback: 'f=fx' });
  const titleBtn = quick().find((a) => a.label.includes('標題'));
  await say(MINA, { postback: titleBtn.data });
  assert.match(last().text, /文字動畫：放大登場/);
  await say(MINA, { postback: 'f=fxkind&k=text' });
  await say(MINA, { postback: 'f=fxset&v=neon' });
  assert.match(last().text, /「標題」的文字動畫改成「霓虹閃爍」/);
  assert.match(last().text, /✨霓虹閃爍/);

  await say(MINA, { postback: 'f=fx' });
  await say(MINA, { postback: titleBtn.data });
  await say(MINA, { postback: 'f=fxkind&k=sound' });
  const mine = quick().find((a) => a.label.includes('我們的歌'));
  assert.ok(mine, '應該列出 NAS 的 MP3');
  await say(MINA, { postback: 'f=fxall' });
  await say(MINA, { postback: mine.data });
  assert.match(last().text, /每一頁的音樂音效改成「🎵我們的歌」/);
  const id = ctx.sessions.get(MINA).ritualId;
  const sounds = ctx.store.pages(id).map((p) => JSON.parse(p.fx).sound);
  assert.ok(sounds.every((s) => s === 'mp3:我們的歌.mp3'));
});

test('尋寶線索：三個線索→揭曉照片→結尾；播放資料帶線索編號與效果', async () => {
  const { ctx, say, last } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  assert.match(last().text, /尋寶線索/);
  await say(MINA, { postback: 'f=flow&v=treasure' });
  await say(MINA, '自訂');
  await say(MINA, '土土');
  await say(MINA, '2 小時後');
  await say(MINA, { postback: 'f=textok' }); // 預告
  await say(MINA, { postback: 'f=skip' });
  await say(MINA, { postback: 'f=textok' }); // 標題
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /【線索 1】/);
  await say(MINA, '去看看冰箱');
  assert.match(last().text, /【線索 2】/);
  await say(MINA, '在會唱歌的地方');
  await say(MINA, { postback: 'f=droppage' }); // 第三個不要
  assert.match(last().text, /【揭曉】/);
  await say(MINA, { type: 'image' });
  await say(MINA, '下一步');
  await say(MINA, { postback: 'f=textok' }); // 結尾
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /線索：「去看看冰箱」/);
  assert.match(last().text, /線索：（拿掉了）/);
  assert.match(last().text, /揭曉：「答案揭曉！」＋1 張照片/);
  const id = ctx.sessions.get(MINA).ritualId;
  const data = ctx.engine.playerData(id, { file: (n) => `/f/${n}`, photo: (i) => `/p/${i}` });
  const clues = data.pages.filter((p) => p.kind === 'clue');
  assert.deepEqual(clues.map((c) => c.n), [1, 2]);
  assert.equal(clues[0].fx.text, 'type');
  const reveal = data.pages.find((p) => p.kind === 'reveal');
  assert.equal(reveal.photos.length, 1);
  assert.equal(reveal.fx.sound, 'drumroll');
});

test('頒獎典禮：懸念與獎項只確認文字；頒獎詞；家人接力依點的順序加頁', async () => {
  const { ctx, say, last } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=full' });
  await say(MINA, { postback: 'f=flow&v=award' });
  await say(MINA, '表揚');
  await say(MINA, '哥哥');
  await say(MINA, '2 小時後');
  await say(MINA, { postback: 'f=textok' }); // 預告
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /【懸念】畫面會顯示：\n「接下來要頒發的是……」/);
  await say(MINA, { postback: 'f=textok' });
  assert.match(last().text, /【獎項】畫面會顯示：\n「哥哥最棒獎」[\s\S]*獎狀/);
  await say(MINA, '年度最會整理房間獎');
  await say(MINA, { postback: 'f=textok' });
  assert.match(last().text, /【頒獎詞】/);

  const relay = setup();
  await relay.say(MINA, '#驚喜');
  await relay.say(MINA, { postback: 'f=mode&v=full' });
  await relay.say(MINA, { postback: 'f=flow&v=relay' });
  await relay.say(MINA, '謝謝');
  await relay.say(MINA, '阿嬤');
  await relay.say(MINA, '2 小時後');
  assert.match(relay.last().text, /家人接力/);
  await relay.say(MINA, '土土');
  await relay.say(MINA, 'Mina');
  await relay.say(MINA, '好了');
  const rid = relay.ctx.sessions.get(MINA).ritualId;
  const kinds = relay.ctx.store.pages(rid).map((p) => (p.kind === 'child' ? p.speaker : p.kind));
  assert.deepEqual(kinds, ['preview', 'title', '土土', 'Mina', 'montage', 'ending']);
  assert.ok(ctx);
});

test('每一步都有「✕ 取消」：確認後整個取消；排好的驚喜可選只結束修改', async () => {
  const { ctx, say, last, quick } = setup();
  await say(MINA, '#驚喜');
  assert.ok(quick().some((a) => a.label === '✕ 取消'));
  await say(MINA, { postback: 'f=mode&v=quick' });
  await say(MINA, '生日');
  await say(MINA, '老婆');
  assert.equal(quick().at(-1).label, '✕ 取消');
  await say(MINA, { postback: 'f=cancel' });
  assert.match(last().text, /確定要取消嗎/);
  await say(MINA, { postback: 'f=cancelno' });
  assert.match(last().text, /好，繼續/);
  await say(MINA, { postback: 'f=cancel' });
  await say(MINA, { postback: 'f=cancelyes' });
  assert.match(last().text, /已整個取消/);
  assert.equal(ctx.sessions.get(MINA), null);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM rituals WHERE status = 'draft'").get().n, 0);

  // 排好的驚喜，在修改中取消
  await say(MINA, '#驚喜');
  await say(MINA, { postback: 'f=mode&v=quick' });
  await say(MINA, '表揚');
  await say(MINA, '哥哥');
  await say(MINA, '2 小時後');
  await say(MINA, '你好棒');
  await say(MINA, { postback: 'f=rec&v=no' });
  assert.equal(quick().at(-1).label, '✕ 取消');
  await say(MINA, { postback: 'f=confirm' });
  await say(MINA, '#驚喜');
  await say(MINA, { postback: quick()[0].data }); // 修改哥哥的驚喜
  await say(MINA, { postback: 'f=cancel' });
  assert.match(last().text, /要取消整個「哥哥的驚喜」/);
  await say(MINA, { postback: 'f=cancelexit' });
  assert.equal(ctx.store.upcomingFor(MINA).length, 1);
  await say(MINA, '#驚喜');
  await say(MINA, { postback: quick()[0].data });
  await say(MINA, { postback: 'f=cancel' });
  await say(MINA, { postback: 'f=cancelyes' });
  assert.match(last().text, /已取消「哥哥的驚喜」/);
  assert.equal(ctx.store.upcomingFor(MINA).length, 0);
});
