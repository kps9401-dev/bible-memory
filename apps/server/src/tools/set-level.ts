// 테스트용: 사용자의 레벨·포인트를 바꾸고, 그 레벨까지의 구절을 암송 완료로 만든다.
// 대결(Level 3+)이나 높은 레벨 기능을 빨리 확인할 때 쓴다. 운영 서버에서는 쓰지 마세요.
//
// 사용법 (저장소 맨 위 폴더에서, 서버를 켠 상태로도 가능):
//   npm run test:level -- <닉네임> <레벨> [포인트]
//   예) npm run test:level -- 은혜 3 500
import { MAX_LEVEL, PROMOTION_REQUIREMENT, VERSES } from '@bm/core';
import { openDb } from '../db';

if (process.env.NODE_ENV === 'production') {
  console.error('운영 모드에서는 사용할 수 없어요.');
  process.exit(1);
}

const [nickname, levelArg, pointsArg] = process.argv.slice(2);
const level = Number(levelArg);
if (!nickname || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
  console.error(`사용법: npm run test:level -- <닉네임> <레벨 1~${MAX_LEVEL}> [포인트]`);
  process.exit(1);
}

const dbPath = process.env.DB_PATH ?? 'bible-memory.db';
const db = openDb(dbPath);
const user = db.prepare('SELECT id, points FROM users WHERE nickname = ?').get(nickname) as
  | { id: number; points: number }
  | undefined;
if (!user) {
  console.error(`'${nickname}' 사용자가 없어요. 앱에서 먼저 가입해 주세요. (DB: ${dbPath})`);
  process.exit(1);
}

const points = pointsArg ? Number(pointsArg) : Math.max(user.points, 500);
db.prepare('UPDATE users SET level = ?, points = ? WHERE id = ?').run(level, points, user.id);

// 이 레벨이 되기 위해 필요했던 만큼(이전 레벨의 승급 조건) 구절을 암송 완료로 표시
const needed = level > 1 ? PROMOTION_REQUIREMENT[level - 1] : 0;
const now = Date.now();
const mark = db.prepare(
  `INSERT INTO progress (user_id, verse_id, memorized_at, stage, due_at) VALUES (?, ?, ?, 1, ?)
   ON CONFLICT(user_id, verse_id) DO UPDATE SET memorized_at = COALESCE(memorized_at, excluded.memorized_at)`,
);
for (const v of VERSES.filter((x) => x.tier < level).slice(0, needed)) {
  mark.run(user.id, v.id, now, now + 3 * 24 * 60 * 60 * 1000);
}
db.close();
console.log(`'${nickname}' → Level ${level}, ${points}P, 암송 완료 ${needed}구절로 설정했어요. 앱에서 화면을 새로 열어 주세요.`);
