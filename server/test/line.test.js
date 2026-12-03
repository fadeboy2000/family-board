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
  };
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

test('驚喜完整流程：主題→主角→時間→孩子→逐頁錄音→排程', async () => {
  const { ctx, say, last, quick } = setup();
  // 聲音庫裡已有阿公錄的標題
  ctx.store.addClip({ purpose: 'title', script: '今天是媽媽的生日', speaker: '阿公', templateKey: 'birthday', protagonist: '老婆', file: 'old.m4a' });

  await say(MINA, '#驚喜');
  assert.match(last().text, /什麼樣的驚喜/);
  await say(MINA, '生日');
  await say(MINA, '老婆');
  await say(MINA, '2 小時後');
  assert.match(last().text, /哪些孩子/);
  await say(MINA, '哥哥');
  await say(MINA, '好了');

  // 預告：新錄一段 → 誰的聲音 → 傳語音 → 用這段
  assert.match(last().text, /【預告】/);
  await say(MINA, { postback: 'f=new' });
  assert.match(last().text, /誰的聲音/);
  await say(MINA, '阿嬤');
  assert.match(last().text, /請阿嬤念/);
  await say(MINA, { type: 'audio', duration: 3200 });
  assert.match(last().text, /收到 阿嬤 的錄音（3 秒）/);
  await say(MINA, { postback: 'f=use' });

  // 標題：聲音庫有阿公的錄音
  assert.match(last().text, /【標題】/);
  const clipBtn = quick().find((a) => a.label.startsWith('阿公'));
  assert.ok(clipBtn, '應該列出聲音庫的錄音');
  await say(MINA, { postback: clipBtn.data });

  // 照片 → 下一步
  assert.match(last().text, /【照片】/);
  await say(MINA, '下一步');

  // 你的話：打字 → 自己錄 → 不錄
  assert.match(last().text, /【你的話】/);
  await say(MINA, '老婆辛苦了，生日快樂');
  assert.match(last().text, /請Mina念/);
  await say(MINA, { postback: 'f=skip' });

  // 孩子的話：選誰錄 → 文字 → 稍後再錄
  assert.match(last().text, /【哥哥的話】這頁要誰錄/);
  await say(MINA, { postback: `f=who&v=${encodeURIComponent('哥哥')}` });
  assert.match(last().text, /請先問哥哥/);
  await say(MINA, '媽媽我愛你');
  assert.match(last().text, /請找哥哥錄/);
  await say(MINA, { postback: 'f=later' });

  // 錄音或影片 → 略過 → 結尾 → 不錄 → 完成
  assert.match(last().text, /錄音或影片/);
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /【結尾】/);
  await say(MINA, { postback: 'f=skip' });
  assert.match(last().text, /設定完成/);
  assert.match(last().text, /還沒錄音：你的話、哥哥的話、結尾/);
  assert.match(last().text, /https:\/\/board\.example\.com\/m\//);

  const r = ctx.store.upcomingFor(MINA)[0];
  assert.equal(r.status, 'scheduled');
  assert.equal(r.protagonist, '老婆');

  // 稍後回來補錄哥哥的話
  await say(MINA, '#驚喜');
  const resume = quick().find((a) => a.label.startsWith('繼續'));
  await say(MINA, { postback: resume.data });
  assert.match(last().text, /請找哥哥錄/);
  await say(MINA, { type: 'audio', duration: 5000 });
  await say(MINA, { postback: 'f=use' });
  assert.match(last().text, /設定完成/);
  assert.doesNotMatch(last().text, /哥哥的話/);
});

test('邀請另一半寫一頁：推播給老婆，她的回覆成為一頁，不出現在 Mina 的流程', async () => {
  const { ctx, say, last, pushes } = setup();
  await say(MINA, '#驚喜');
  await say(MINA, '表揚');
  await say(MINA, '哥哥');
  await say(MINA, '3 小時後');
  await say(MINA, '都不用');
  await say(MINA, { postback: 'f=skip' }); // 預告不錄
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
