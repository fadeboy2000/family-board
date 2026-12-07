import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  line_message_id TEXT,
  sender TEXT NOT NULL,
  kind TEXT NOT NULL,            -- text | image | sticker
  text TEXT,
  media TEXT,                    -- 圖片檔名或貼圖網址
  pinned INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_line ON messages(line_message_id);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,           -- 來源前綴＋原始 ID，例如 syno:1234、local:2023/a.jpg
  source TEXT NOT NULL,
  ref TEXT NOT NULL,             -- 來源內部參照（Synology item id 或相對路徑）
  cache_key TEXT,
  taken_at INTEGER,              -- epoch ms
  month_day TEXT,                -- MM-DD（台灣時區），算那年今日用
  place TEXT,
  people TEXT,                   -- JSON 陣列
  album TEXT,
  excluded INTEGER NOT NULL DEFAULT 0,
  seen_at INTEGER                -- 最後一次在索引中看到
);
CREATE INDEX IF NOT EXISTS idx_photos_md ON photos(month_day);

CREATE TABLE IF NOT EXISTS photo_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo_id TEXT NOT NULL,
  shown_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  user_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 儀式模板：一個主題的頁面順序與預設台詞，之後每個節日都是一個模板
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  pages TEXT NOT NULL,           -- JSON：[{ kind, prompt, script }]
  created_at INTEGER NOT NULL
);

-- 一次儀式（驚喜）的實例
CREATE TABLE IF NOT EXISTS rituals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_key TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  protagonist TEXT,
  scheduled_at INTEGER,
  status TEXT NOT NULL,          -- draft | scheduled | due | playing | waiting_tv | played | cancelled
  due_at INTEGER,
  snooze_until INTEGER,
  reminded INTEGER NOT NULL DEFAULT 0,
  preview_token TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ritual_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ritual_id INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  kind TEXT NOT NULL,            -- preview | title | montage | words | child | media | ending
  text TEXT,
  speaker TEXT,
  recorder TEXT,                 -- 實際錄音的人（孩子那頁可能由爸媽代念）
  voice_clip_id INTEGER,
  media TEXT,                    -- JSON 陣列：照片 ID 或檔名
  status TEXT NOT NULL DEFAULT 'pending'  -- pending | later | done | skipped
);

-- 聲音庫：預告、標題、結尾可重複使用；孩子那頁與各自的話 reusable = 0
CREATE TABLE IF NOT EXISTS voice_clips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purpose TEXT NOT NULL,         -- preview | title | ending | words | child
  script TEXT,
  speaker TEXT NOT NULL,
  template_key TEXT,
  protagonist TEXT,
  file TEXT NOT NULL,
  duration_ms INTEGER,
  reusable INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
`;

/** 舊資料庫補上新欄位（CREATE TABLE IF NOT EXISTS 不會幫已存在的表加欄位） */
const COLUMNS = [
  ['ritual_pages', 'recorder', 'TEXT'],
  ['ritual_pages', 'fx', 'TEXT'], // JSON：{ text, photo, deco, sound } 這一頁的效果
  ['rituals', 'mode', "TEXT NOT NULL DEFAULT 'full'"], // quick | full
  ['rituals', 'flow', "TEXT NOT NULL DEFAULT 'classic'"], // quick | classic | timemachine | treasure | relay | award
];

function migrate(db) {
  for (const [table, col, type] of COLUMNS) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
    if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'board.sqlite'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** 測試用記憶體資料庫 */
export function openMemoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}
