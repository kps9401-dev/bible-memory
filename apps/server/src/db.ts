import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  level INTEGER NOT NULL DEFAULT 1,
  points INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  last_active_date TEXT,
  created_at INTEGER NOT NULL
);

-- 구절별 암송 진도
CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id),
  verse_id TEXT NOT NULL,
  memorized_at INTEGER,          -- 암송 인증 시각 (NULL = 아직 인증 전)
  stage INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER,                -- 다음 복습 시각
  best_accuracy REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, verse_id)
);

-- 서버가 발급한 시도(시간 제한은 서버 시계로 판정)
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  verse_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  purpose TEXT NOT NULL,         -- practice | certify | review | promotion
  test_id INTEGER,
  started_at INTEGER NOT NULL,
  deadline_at INTEGER,           -- NULL = 시간 제한 없음(연습)
  finished_at INTEGER,
  accuracy REAL,
  passed INTEGER,
  result TEXT                    -- passed | failed | timeout | left_screen
);

CREATE TABLE IF NOT EXISTS promotion_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  from_level INTEGER NOT NULL,
  verse_ids TEXT NOT NULL,       -- JSON 배열
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  passed INTEGER,
  result TEXT
);

CREATE TABLE IF NOT EXISTS points_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_time ON points_ledger(created_at);
`;

export function openDb(path: string): DB {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}
