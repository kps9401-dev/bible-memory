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

// 2단계: 대결 기록
const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS battles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,              -- random | room
  team_size INTEGER NOT NULL,
  stake INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  winner_team TEXT,                -- A | B | NULL(무승부)
  score_a INTEGER NOT NULL DEFAULT 0,
  score_b INTEGER NOT NULL DEFAULT 0,
  end_reason TEXT
);
CREATE TABLE IF NOT EXISTS battle_players (
  battle_id INTEGER NOT NULL REFERENCES battles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  team TEXT NOT NULL,
  rating_before INTEGER NOT NULL,
  rating_after INTEGER,
  points_delta INTEGER NOT NULL DEFAULT 0,
  forfeited INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (battle_id, user_id)
);
`;

// 성경퀴즈: 암송과 별도의 점수·레벨·순위·대결
const SCHEMA_QUIZ = `
CREATE TABLE IF NOT EXISTS quiz_stats (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  score INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 1000,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS quiz_progress (
  user_id INTEGER NOT NULL REFERENCES users(id),
  quiz_id TEXT NOT NULL,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  in_wrong_note INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, quiz_id)
);
CREATE TABLE IF NOT EXISTS quiz_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,              -- daily | level | category | review
  day TEXT,                        -- 오늘의 퀴즈 날짜 (한국 시간)
  items TEXT NOT NULL,             -- JSON 배열 [{ id, choices }]
  idx INTEGER NOT NULL DEFAULT 0,  -- 지금 풀 문제 번호 (0부터)
  asked_at INTEGER,                -- NULL = 아직 문제를 보여 주지 않음
  deadline_at INTEGER,
  correct INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  bonus INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_quiz_sessions_user ON quiz_sessions(user_id, finished_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_daily ON quiz_sessions(user_id, day) WHERE kind = 'daily';
CREATE TABLE IF NOT EXISTS quiz_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quiz_ledger_time ON quiz_ledger(created_at);
CREATE TABLE IF NOT EXISTS quiz_battles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  team_size INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  winner_team TEXT,
  score_a INTEGER NOT NULL DEFAULT 0,
  score_b INTEGER NOT NULL DEFAULT 0,
  end_reason TEXT
);
CREATE TABLE IF NOT EXISTS quiz_battle_players (
  battle_id INTEGER NOT NULL REFERENCES quiz_battles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  team TEXT NOT NULL,
  rating_before INTEGER NOT NULL,
  rating_after INTEGER,
  points_delta INTEGER NOT NULL DEFAULT 0,
  forfeited INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (battle_id, user_id)
);
`;

// 비밀번호 찾기 인증번호 (사용자마다 마지막 하나만)
const SCHEMA_RESET = `
CREATE TABLE IF NOT EXISTS password_resets (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  email TEXT NOT NULL,
  code_hash TEXT,                  -- NULL = 이미 사용함
  expires_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL,
  day TEXT NOT NULL,               -- 하루 횟수 제한용 (한국 시간)
  day_count INTEGER NOT NULL
);
`;

/** 계정을 지울 때 함께 지울 성경퀴즈 테이블 */
export const QUIZ_USER_TABLES = ['quiz_stats', 'quiz_progress', 'quiz_sessions', 'quiz_ledger', 'quiz_battle_players'];

/** 1단계 DB에 2단계 컬럼을 추가한다 */
const USER_COLUMNS_V2: [string, string][] = [
  ['rating', 'INTEGER NOT NULL DEFAULT 1000'],
  ['email', 'TEXT'],
  ['password_hash', 'TEXT'],
  ['subscription_until', 'INTEGER'],
  ['subscription_plan', 'TEXT'],
  ['suspicious_count', 'INTEGER NOT NULL DEFAULT 0'],
  ['google_sub', 'TEXT'], // 연결된 Google 계정의 고유 번호
  ['email_verified', 'INTEGER NOT NULL DEFAULT 0'], // Google 로그인이나 인증번호로 본인 이메일임이 확인됨
];

export function openDb(path: string): DB {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.exec(SCHEMA_V2);
  db.exec(SCHEMA_QUIZ);
  db.exec(SCHEMA_RESET);
  for (const [name, def] of USER_COLUMNS_V2) addColumn(db, 'users', name, def);
  addColumn(db, 'attempts', 'flagged', 'TEXT'); // 의심 입력 사유 (too_fast 등)
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub)');
  return db;
}

function addColumn(db: DB, table: string, name: string, def: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
