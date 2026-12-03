import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

// 開發時讀專案根目錄的 config.env（或 server/.env）；Docker 內由 env_file 提供
for (const f of [path.join(serverRoot, '..', 'config.env'), path.join(serverRoot, '.env')]) {
  if (fs.existsSync(f)) {
    process.loadEnvFile(f);
    break;
  }
}

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

/** "Mina:Uxxx,老婆:Uyyy" → [{ name, userId }] */
function parseFamily(v) {
  return list(v)
    .map((pair) => {
      const i = pair.lastIndexOf(':');
      if (i < 0) return null;
      return { name: pair.slice(0, i).trim(), userId: pair.slice(i + 1).trim() };
    })
    .filter((x) => x && x.name && x.userId);
}

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || path.join(serverRoot, '..', 'data'));
  return {
    port: Number(env.PORT || 8080), // 區網：電視與看板
    publicPort: Number(env.PUBLIC_PORT || 8081), // 對外：只有 LINE webhook 與手機頁
    tz: env.TZ || 'Asia/Taipei',
    boardToken: env.BOARD_TOKEN || '',
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    dataDir,
    boardDir: path.resolve(serverRoot, '..', 'board'),
    line: {
      channelSecret: env.LINE_CHANNEL_SECRET || '',
      accessToken: env.LINE_CHANNEL_ACCESS_TOKEN || '',
      family: parseFamily(env.LINE_FAMILY),
    },
    familyMembers: list(env.FAMILY_MEMBERS || 'Mina,老婆,哥哥,土土,阿公,阿嬤'),
    children: list(env.FAMILY_CHILDREN || '哥哥,土土'),
    photos: {
      source: env.PHOTO_SOURCE || 'local',
      localDir: env.LOCAL_PHOTO_DIR || '/photos',
      synoUrl: (env.SYNO_URL || '').replace(/\/$/, ''),
      synoUser: env.SYNO_USER || '',
      synoPass: env.SYNO_PASS || '',
      synoSpace: env.SYNO_SPACE === 'team' ? 'team' : 'personal',
      albumIds: list(env.SYNO_ALBUM_IDS),
    },
    weather: {
      apiKey: env.CWA_API_KEY || '',
      location: env.CWA_LOCATION || '臺北市',
    },
    // 已決定的產品規則，集中在這裡方便之後調整
    rules: {
      boardMessageCount: 4, // 看板只顯示最近 4 則
      messageHideAfterMs: 24 * 3600e3, // 24 小時後自動收起（置頂除外）
      countdownSeconds: 10, // 驚喜到點 10 秒倒數
      snoozeMs: 10 * 60e3, // 按返回延後 10 分鐘
      previewWaitMs: 2 * 3600e3, // 預告最多等 2 小時
      missingVoiceReminderMs: 3600e3, // 播放前 1 小時提醒還缺哪幾頁
      childTextLeadMs: 3000, // 孩子那頁先顯示文字幾秒再播錄音
      pageTailMs: 1500, // 每頁停留 = 錄音長度 + 1.5 秒
      recentPhotosForRemoval: 5, // #不要這張 回傳最近 5 張
    },
  };
}

export const config = loadConfig();
