// 계정 복구: 닉네임으로만 가입해서 로그인 방법(이메일·Google)을 연결하지 못한 채 기기를 잃은 경우.
//
// 1) 새 기기에서 임시 닉네임으로 가입하고, 프로필 탭에서 이메일·비밀번호나 Google을 연결한다.
// 2) 이 도구로 임시 계정의 로그인 방법을 원래 계정으로 옮긴다. 임시 계정은 지운다.
// 3) 새 기기에서 로그아웃 후 그 이메일이나 Google로 로그인하면 원래 계정으로 들어간다.
//
// 사용법: tsx apps/server/src/tools/move-login.ts <원래닉네임> <임시닉네임>
// 운영 서버에서는 GitHub Actions의 "계정 복구" 작업이 이 도구를 실행한다.
import { QUIZ_USER_TABLES, openDb } from '../db';

const [original, temp] = process.argv.slice(2);
const valid = (s: string | undefined) => !!s && /^[\p{L}\p{N}_]{2,12}$/u.test(s);
if (!valid(original) || !valid(temp) || original === temp) {
  console.error('사용법: move-login.ts <원래닉네임> <임시닉네임>');
  process.exit(1);
}

const db = openDb(process.env.DB_PATH ?? 'bible-memory.db');
type Row = {
  id: number;
  nickname: string;
  email: string | null;
  password_hash: string | null;
  email_verified: number;
  google_sub: string | null;
};
const find = (n: string) =>
  db.prepare('SELECT id, nickname, email, password_hash, email_verified, google_sub FROM users WHERE nickname = ?').get(n) as Row | undefined;

const from = find(temp!);
const to = find(original!);
if (!to) fail(`원래 계정 '${original}'을(를) 찾을 수 없어요.`);
if (!from) fail(`임시 계정 '${temp}'을(를) 찾을 수 없어요.`);
if (!from.google_sub && !(from.email && from.password_hash)) fail(`임시 계정 '${temp}'에 이메일이나 Google이 연결되어 있지 않아요. 프로필 탭에서 먼저 연결해 주세요.`);
if (to.email || to.google_sub) fail(`원래 계정 '${original}'에는 이미 이메일이나 Google이 연결되어 있어요. 그 방법으로 로그인해 주세요.`);
const battles = db.prepare('SELECT COUNT(*) AS n FROM battle_players WHERE user_id = ?').get(from.id) as { n: number };
if (battles.n > 0) fail(`임시 계정 '${temp}'에 대결 기록이 있어 지울 수 없어요.`);

db.exec('BEGIN');
try {
  // 이메일과 Google은 한 계정에만 연결될 수 있으므로 임시 계정에서 먼저 뗀 뒤 옮긴다
  db.prepare('UPDATE users SET email = NULL, password_hash = NULL, google_sub = NULL WHERE id = ?').run(from.id);
  db.prepare('UPDATE users SET email = ?, password_hash = ?, email_verified = ?, google_sub = ? WHERE id = ?').run(
    from.email,
    from.password_hash,
    from.email_verified,
    from.google_sub,
    to.id,
  );
  for (const table of ['progress', 'attempts', 'promotion_tests', 'points_ledger', 'password_resets', ...QUIZ_USER_TABLES]) {
    db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(from.id);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(from.id);
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  throw e;
}
console.log(`✅ '${temp}'의 로그인 방법을 '${original}'(으)로 옮기고, 임시 계정을 지웠어요.`);

function fail(message: string): never {
  console.error(`::error::${message}`);
  process.exit(1);
}
