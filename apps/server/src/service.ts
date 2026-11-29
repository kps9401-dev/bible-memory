import { createHash, randomBytes } from 'node:crypto';
import {
  GAME_UNLOCK_LEVEL,
  MAX_LEVEL,
  POINTS,
  PROMOTION_PASS_RATIO,
  PROMOTION_QUESTIONS,
  PROMOTION_REQUIREMENT,
  VERSES,
  certifyModeForTier,
  dailyBonus,
  getVerse,
  grade,
  modeAllowedForCertify,
  reviewIntervalDays,
  timeLimitSec,
  verseUnlocked,
  type DrillMode,
} from '@bm/core';
import type { DB } from './db';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Purpose = 'practice' | 'certify' | 'review' | 'promotion';
const PURPOSES: Purpose[] = ['practice', 'certify', 'review', 'promotion'];
const MODES: DrillMode[] = ['order', 'initials', 'full'];

/** 네트워크 지연을 감안한 제출 유예 시간 */
const SUBMIT_GRACE_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface UserRow {
  id: number;
  nickname: string;
  level: number;
  points: number;
  streak: number;
  last_active_date: string | null;
}

interface ProgressRow {
  verse_id: string;
  memorized_at: number | null;
  stage: number;
  due_at: number | null;
  best_accuracy: number;
  attempts: number;
}

interface AttemptRow {
  id: number;
  user_id: number;
  verse_id: string;
  mode: DrillMode;
  purpose: Purpose;
  test_id: number | null;
  deadline_at: number | null;
  finished_at: number | null;
}

interface TestRow {
  id: number;
  user_id: number;
  from_level: number;
  verse_ids: string;
  finished_at: number | null;
  result: string | null;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** 한국 시간 기준 날짜 문자열 (연속 출석 계산용) */
function kstDate(ms: number): string {
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export class Service {
  constructor(private db: DB, private now: () => number = Date.now) {}

  // ---------- 계정 ----------

  register(nicknameRaw: unknown) {
    const nickname = typeof nicknameRaw === 'string' ? nicknameRaw.trim() : '';
    if (!/^[\p{L}\p{N}_]{2,12}$/u.test(nickname)) {
      throw new ApiError(400, '닉네임은 2~12자의 한글·영문·숫자·밑줄만 쓸 수 있습니다.');
    }
    const exists = this.db.prepare('SELECT 1 FROM users WHERE nickname = ?').get(nickname);
    if (exists) throw new ApiError(409, '이미 사용 중인 닉네임입니다.');
    const token = randomBytes(32).toString('hex');
    const info = this.db
      .prepare('INSERT INTO users (nickname, token_hash, created_at) VALUES (?, ?, ?)')
      .run(nickname, hashToken(token), this.now());
    return { token, user: this.me(Number(info.lastInsertRowid)) };
  }

  authenticate(token: string | undefined): number {
    if (!token) throw new ApiError(401, '로그인이 필요합니다.');
    const row = this.db.prepare('SELECT id FROM users WHERE token_hash = ?').get(hashToken(token)) as
      | { id: number }
      | undefined;
    if (!row) throw new ApiError(401, '로그인 정보가 올바르지 않습니다.');
    return row.id;
  }

  private user(userId: number): UserRow {
    const u = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!u) throw new ApiError(404, '사용자를 찾을 수 없습니다.');
    return u;
  }

  private memorizedCount(userId: number): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND memorized_at IS NOT NULL')
      .get(userId) as { n: number };
    return r.n;
  }

  private dueCount(userId: number): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND memorized_at IS NOT NULL AND due_at <= ?')
      .get(userId, this.now()) as { n: number };
    return r.n;
  }

  me(userId: number) {
    const u = this.user(userId);
    const memorized = this.memorizedCount(userId);
    const required = u.level < MAX_LEVEL ? PROMOTION_REQUIREMENT[u.level] : null;
    return {
      id: u.id,
      nickname: u.nickname,
      level: u.level,
      points: u.points,
      streak: u.streak,
      memorized,
      totalVerses: VERSES.length,
      dueReviews: this.dueCount(userId),
      nextLevel: required === null ? null : { level: u.level + 1, required, canPromote: memorized >= required },
      maxLevel: MAX_LEVEL,
      gameUnlocked: u.level >= GAME_UNLOCK_LEVEL,
      rank: this.rankOf(u),
    };
  }

  // ---------- 구절 ----------

  verses(userId: number) {
    const u = this.user(userId);
    const rows = this.db.prepare('SELECT * FROM progress WHERE user_id = ?').all(userId) as unknown as ProgressRow[];
    const progress = new Map(rows.map((r) => [r.verse_id, r]));
    const now = this.now();
    return VERSES.map((v) => {
      const p = progress.get(v.id);
      const memorized = !!p?.memorized_at;
      return {
        ...v,
        certifyMode: certifyModeForTier(v.tier),
        status: !verseUnlocked(v.tier, u.level)
          ? 'locked'
          : !memorized
            ? 'new'
            : (p!.due_at ?? 0) <= now
              ? 'due'
              : 'memorized',
        stage: p?.stage ?? 0,
        dueAt: memorized ? p!.due_at : null,
        bestAccuracy: p?.best_accuracy ?? 0,
        attempts: p?.attempts ?? 0,
      };
    });
  }

  // ---------- 암송 시도 ----------

  startAttempt(userId: number, body: { verseId?: unknown; mode?: unknown; purpose?: unknown; testId?: unknown }) {
    const u = this.user(userId);
    const verse = getVerse(String(body.verseId ?? ''));
    if (!verse) throw new ApiError(404, '구절을 찾을 수 없습니다.');
    const mode = body.mode as DrillMode;
    if (!MODES.includes(mode)) throw new ApiError(400, '알 수 없는 모드입니다.');
    const purpose = body.purpose as Purpose;
    if (!PURPOSES.includes(purpose)) throw new ApiError(400, '알 수 없는 시도 종류입니다.');

    const now = this.now();
    const progress = this.db
      .prepare('SELECT * FROM progress WHERE user_id = ? AND verse_id = ?')
      .get(userId, verse.id) as ProgressRow | undefined;
    let testId: number | null = null;

    if (purpose !== 'practice' && !modeAllowedForCertify(mode, verse.tier)) {
      throw new ApiError(400, `이 구절은 '${certifyModeForTier(verse.tier)}' 이상 모드로 인증해야 합니다.`);
    }

    if (purpose === 'practice' || purpose === 'certify') {
      if (!verseUnlocked(verse.tier, u.level)) {
        throw new ApiError(403, `Level ${verse.tier}부터 열리는 구절입니다.`);
      }
    }
    if (purpose === 'certify' && progress?.memorized_at) {
      throw new ApiError(409, '이미 암송 인증한 구절입니다. 복습으로 실력을 유지하세요.');
    }
    if (purpose === 'review') {
      if (!progress?.memorized_at) throw new ApiError(409, '먼저 암송 인증을 받아야 합니다.');
      if ((progress.due_at ?? 0) > now) throw new ApiError(409, '아직 복습할 때가 아닙니다.');
    }
    if (purpose === 'promotion') {
      const test = this.openTest(userId, Number(body.testId));
      const ids = JSON.parse(test.verse_ids) as string[];
      if (!ids.includes(verse.id)) throw new ApiError(400, '이 승급 시험의 문제가 아닙니다.');
      const done = this.db
        .prepare('SELECT 1 FROM attempts WHERE test_id = ? AND verse_id = ?')
        .get(test.id, verse.id);
      if (done) throw new ApiError(409, '이미 푼 문제입니다.');
      testId = test.id;
    }

    const limit = purpose === 'practice' ? null : timeLimitSec(mode, verse.text, u.level);
    const deadline = limit === null ? null : now + limit * 1000;
    const info = this.db
      .prepare(
        `INSERT INTO attempts (user_id, verse_id, mode, purpose, test_id, started_at, deadline_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, verse.id, mode, purpose, testId, now, deadline);

    return {
      attemptId: Number(info.lastInsertRowid),
      verse: { id: verse.id, ref: verse.ref, text: verse.text, tier: verse.tier },
      mode,
      purpose,
      timeLimitSec: limit,
      deadlineAt: deadline,
      serverNow: now,
    };
  }

  private attempt(userId: number, attemptId: number): AttemptRow {
    const a = this.db.prepare('SELECT * FROM attempts WHERE id = ? AND user_id = ?').get(attemptId, userId) as
      | AttemptRow
      | undefined;
    if (!a) throw new ApiError(404, '시도를 찾을 수 없습니다.');
    if (a.finished_at) throw new ApiError(409, '이미 끝난 시도입니다.');
    return a;
  }

  submitAttempt(userId: number, attemptId: number, answer: unknown) {
    const a = this.attempt(userId, attemptId);
    const verse = getVerse(a.verse_id)!;
    const now = this.now();
    const timedOut = a.deadline_at !== null && now > a.deadline_at + SUBMIT_GRACE_MS;

    const normalized = Array.isArray(answer) ? answer.map(String) : typeof answer === 'string' ? answer : '';
    const graded = grade(a.mode, verse.text, normalized);
    const passed = graded.passed && !timedOut;
    const result = timedOut ? 'timeout' : passed ? 'passed' : 'failed';

    const awards: { reason: string; amount: number }[] = [];
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('UPDATE attempts SET finished_at = ?, accuracy = ?, passed = ?, result = ? WHERE id = ?')
        .run(now, graded.accuracy, passed ? 1 : 0, result, a.id);

      this.db
        .prepare(
          `INSERT INTO progress (user_id, verse_id, best_accuracy, attempts) VALUES (?, ?, ?, 1)
           ON CONFLICT(user_id, verse_id) DO UPDATE SET
             attempts = attempts + 1,
             best_accuracy = MAX(best_accuracy, excluded.best_accuracy)`,
        )
        .run(userId, verse.id, timedOut ? 0 : graded.accuracy);

      if (a.purpose === 'certify' && passed) {
        this.db
          .prepare('UPDATE progress SET memorized_at = ?, stage = 0, due_at = ? WHERE user_id = ? AND verse_id = ?')
          .run(now, now + reviewIntervalDays(0) * DAY_MS, userId, verse.id);
        awards.push({ reason: `암송 인증 ${verse.ref}`, amount: POINTS.certify });
      }

      if (a.purpose === 'review') {
        const p = this.db
          .prepare('SELECT stage FROM progress WHERE user_id = ? AND verse_id = ?')
          .get(userId, verse.id) as { stage: number };
        if (passed) {
          const stage = p.stage + 1;
          this.db
            .prepare('UPDATE progress SET stage = ?, due_at = ? WHERE user_id = ? AND verse_id = ?')
            .run(stage, now + reviewIntervalDays(stage) * DAY_MS, userId, verse.id);
          awards.push({ reason: `복습 ${verse.ref}`, amount: POINTS.review });
        } else {
          // 복습 실패: 처음 주기부터 다시
          this.db
            .prepare('UPDATE progress SET stage = 0, due_at = ? WHERE user_id = ? AND verse_id = ?')
            .run(now, userId, verse.id);
        }
      }

      if (awards.length > 0) {
        const bonus = this.touchStreak(userId, now);
        if (bonus) awards.push(bonus);
        for (const aw of awards) this.addPoints(userId, aw.amount, aw.reason, now);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }

    return {
      accuracy: graded.accuracy,
      passed,
      result,
      awards,
      pointsAwarded: awards.reduce((s, x) => s + x.amount, 0),
      correctText: verse.text,
      me: this.me(userId),
    };
  }

  /** 화면 이탈 등으로 시도를 중단(실패 처리)한다. 승급 시험 중이면 시험 전체가 실패한다. */
  abortAttempt(userId: number, attemptId: number, reason: unknown) {
    const a = this.attempt(userId, attemptId);
    const result = reason === 'left_screen' ? 'left_screen' : 'failed';
    const now = this.now();
    this.db
      .prepare('UPDATE attempts SET finished_at = ?, accuracy = 0, passed = 0, result = ? WHERE id = ?')
      .run(now, result, a.id);
    if (a.purpose === 'review') {
      this.db
        .prepare('UPDATE progress SET stage = 0, due_at = ? WHERE user_id = ? AND verse_id = ?')
        .run(now, userId, a.verse_id);
    }
    if (a.purpose === 'promotion' && a.test_id && result === 'left_screen') {
      this.closeTest(a.test_id, false, 'left_screen');
    }
    return { result };
  }

  dueReviews(userId: number) {
    return this.verses(userId).filter((v) => v.status === 'due');
  }

  // ---------- 승급 시험 ----------

  private openTest(userId: number, testId: number): TestRow {
    const t = this.db.prepare('SELECT * FROM promotion_tests WHERE id = ? AND user_id = ?').get(testId, userId) as
      | TestRow
      | undefined;
    if (!t) throw new ApiError(404, '승급 시험을 찾을 수 없습니다.');
    if (t.finished_at) throw new ApiError(409, '이미 끝난 승급 시험입니다.');
    return t;
  }

  private closeTest(testId: number, passed: boolean, result: string) {
    this.db
      .prepare('UPDATE promotion_tests SET finished_at = ?, passed = ?, result = ? WHERE id = ?')
      .run(this.now(), passed ? 1 : 0, result, testId);
  }

  startPromotion(userId: number) {
    const u = this.user(userId);
    if (u.level >= MAX_LEVEL) {
      throw new ApiError(409, `현재 앱에서는 Level ${MAX_LEVEL}이 최고 레벨입니다. 다음 업데이트를 기다려 주세요.`);
    }
    const required = PROMOTION_REQUIREMENT[u.level];
    const memorized = this.db
      .prepare('SELECT verse_id FROM progress WHERE user_id = ? AND memorized_at IS NOT NULL')
      .all(userId) as { verse_id: string }[];
    if (memorized.length < required) {
      throw new ApiError(409, `승급 시험에는 암송 인증 ${required}구절이 필요합니다. (현재 ${memorized.length}구절)`);
    }
    // 끝나지 않은 이전 시험은 실패 처리
    this.db
      .prepare(
        `UPDATE promotion_tests SET finished_at = ?, passed = 0, result = 'abandoned'
         WHERE user_id = ? AND finished_at IS NULL`,
      )
      .run(this.now(), userId);

    const ids = memorized.map((m) => m.verse_id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const picked = ids.slice(0, PROMOTION_QUESTIONS);
    const info = this.db
      .prepare('INSERT INTO promotion_tests (user_id, from_level, verse_ids, started_at) VALUES (?, ?, ?, ?)')
      .run(userId, u.level, JSON.stringify(picked), this.now());
    return {
      testId: Number(info.lastInsertRowid),
      fromLevel: u.level,
      toLevel: u.level + 1,
      passRatio: PROMOTION_PASS_RATIO,
      questions: picked.map((id) => {
        const v = getVerse(id)!;
        return { verseId: v.id, ref: v.ref, mode: certifyModeForTier(v.tier) };
      }),
    };
  }

  finishPromotion(userId: number, testId: number) {
    const t = this.openTest(userId, testId);
    const total = (JSON.parse(t.verse_ids) as string[]).length;
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM attempts WHERE test_id = ? AND passed = 1')
      .get(t.id) as { n: number };
    const needed = Math.ceil(total * PROMOTION_PASS_RATIO);
    const passed = r.n >= needed;
    const awards: { reason: string; amount: number }[] = [];

    this.db.exec('BEGIN');
    try {
      this.closeTest(t.id, passed, passed ? 'passed' : 'failed');
      if (passed) {
        const newLevel = t.from_level + 1;
        this.db.prepare('UPDATE users SET level = MAX(level, ?) WHERE id = ?').run(newLevel, userId);
        awards.push({ reason: `Level ${newLevel} 승급`, amount: POINTS.promotion });
        this.addPoints(userId, POINTS.promotion, awards[0].reason, this.now());
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { passed, correct: r.n, total, needed, awards, me: this.me(userId) };
  }

  // ---------- 포인트 / 랭킹 ----------

  private addPoints(userId: number, amount: number, reason: string, at: number) {
    this.db
      .prepare('INSERT INTO points_ledger (user_id, amount, reason, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, amount, reason, at);
    this.db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(amount, userId);
  }

  /** 오늘 첫 성공이면 연속 출석을 갱신하고 보너스를 돌려준다. */
  private touchStreak(userId: number, now: number) {
    const u = this.user(userId);
    const today = kstDate(now);
    if (u.last_active_date === today) return null;
    const yesterday = kstDate(now - DAY_MS);
    const streak = u.last_active_date === yesterday ? u.streak + 1 : 1;
    this.db.prepare('UPDATE users SET streak = ?, last_active_date = ? WHERE id = ?').run(streak, today, userId);
    return { reason: `연속 ${streak}일 암송 보너스`, amount: dailyBonus(streak) };
  }

  private rankOf(u: UserRow): number {
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM users
         WHERE points > ? OR (points = ? AND level > ?) OR (points = ? AND level = ? AND id < ?)`,
      )
      .get(u.points, u.points, u.level, u.points, u.level, u.id) as { n: number };
    return r.n + 1;
  }

  leaderboard(userId: number, period: unknown, limit = 50) {
    if (period === 'week') {
      const since = this.now() - 7 * DAY_MS;
      const rows = this.db
        .prepare(
          `SELECT u.id, u.nickname, u.level, SUM(l.amount) AS points
           FROM points_ledger l JOIN users u ON u.id = l.user_id
           WHERE l.created_at >= ?
           GROUP BY u.id ORDER BY points DESC, u.level DESC, u.id ASC`,
        )
        .all(since) as { id: number; nickname: string; level: number; points: number }[];
      const ranked = rows.map((r, i) => ({ rank: i + 1, ...r }));
      const mine = ranked.find((r) => r.id === userId);
      const u = this.user(userId);
      return {
        period: 'week',
        entries: ranked.slice(0, limit),
        me: mine ?? { rank: null, id: u.id, nickname: u.nickname, level: u.level, points: 0 },
      };
    }
    const rows = this.db
      .prepare('SELECT id, nickname, level, points FROM users ORDER BY points DESC, level DESC, id ASC LIMIT ?')
      .all(limit) as { id: number; nickname: string; level: number; points: number }[];
    const u = this.user(userId);
    return {
      period: 'all',
      entries: rows.map((r, i) => ({ rank: i + 1, ...r })),
      me: { rank: this.rankOf(u), id: u.id, nickname: u.nickname, level: u.level, points: u.points },
    };
  }
}
