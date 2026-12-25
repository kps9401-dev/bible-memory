import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  GAME_UNLOCK_LEVEL,
  MAX_LEVEL,
  POINTS,
  PROMOTION_PASS_RATIO,
  PROMOTION_QUESTIONS,
  PROMOTION_REQUIREMENT,
  SUBSCRIPTION,
  VERSES,
  battleStake,
  eloNext,
  tooFast,
  type PlanId,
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
import { QUIZ_USER_TABLES, type DB } from './db';
import { QuizService } from './quiz';
import { ApiError, kstDate, type Team } from './shared';

export { ApiError, type Team };

export type Purpose = 'practice' | 'certify' | 'review' | 'promotion';
const PURPOSES: Purpose[] = ['practice', 'certify', 'review', 'promotion'];
const MODES: DrillMode[] = ['order', 'initials', 'full', 'voice'];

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
  created_at: number;
  rating: number;
  email: string | null;
  password_hash: string | null;
  google_sub: string | null;
  subscription_until: number | null;
  subscription_plan: string | null;
}

export interface ServiceOptions {
  /** 개발용 결제(실제 결제 없이 구독 활성화) 허용 여부 */
  devBilling?: boolean;
  /** 모든 기능 무료 개방 (스토어 결제를 붙이기 전 첫 출시). 켜면 구독 없이 모두 쓸 수 있다 */
  freeAccess?: boolean;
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
  started_at: number;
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

/** 저장된 토큰이 더 이상 맞지 않을 때 (대부분 다른 기기에서 새로 로그인한 경우) */
export const SESSION_REVOKED_MESSAGE = '다른 기기에서 로그인되어 이 기기는 로그아웃되었습니다. 다시 로그인해 주세요.';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class Service {
  /** 성경퀴즈 (암송과 점수·레벨·순위를 따로 관리) */
  readonly quiz: QuizService;

  constructor(
    private db: DB,
    private now: () => number = Date.now,
    private options: ServiceOptions = {},
  ) {
    this.quiz = new QuizService(db, now);
  }

  /** 새 기기 로그인으로 기존 로그인이 해지될 때 알림 (열려 있는 대결 연결 끊기 등) */
  private revokeListeners = new Set<(userId: number) => void>();
  onSessionRevoked(listener: (userId: number) => void): () => void {
    this.revokeListeners.add(listener);
    return () => this.revokeListeners.delete(listener);
  }

  // ---------- 계정 ----------

  register(nicknameRaw: unknown) {
    const nickname = typeof nicknameRaw === 'string' ? nicknameRaw.trim() : '';
    if (!/^[\p{L}\p{N}_]{2,12}$/u.test(nickname)) {
      throw new ApiError(400, '닉네임은 2~12자의 한글·영문·숫자·밑줄만 쓸 수 있습니다.');
    }
    const exists = this.db.prepare('SELECT 1 FROM users WHERE nickname = ?').get(nickname);
    if (exists) {
      throw new ApiError(409, '이미 사용 중인 닉네임입니다. 내 계정이라면 아래 로그인 버튼을 눌러 주세요.');
    }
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
    if (!row) throw new ApiError(401, SESSION_REVOKED_MESSAGE);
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
      rating: u.rating,
      battleStake: battleStake(u.level),
      email: u.email,
      hasPassword: !!u.password_hash,
      googleLinked: !!u.google_sub,
      subscription: this.subscription(u),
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
      if (verse.tier > SUBSCRIPTION.freeMaxTier && !this.subscription(u).active) {
        throw new ApiError(402, `무료 체험이 끝났어요. ${verse.tier}단계 구절은 구독 후 이용할 수 있어요.`);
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
    // 커닝 방지: 사람이 칠 수 없는 속도로 정답을 냈으면(붙여넣기·자동 입력) 실패 처리
    const suspicious =
      a.purpose !== 'practice' && graded.passed && !timedOut && tooFast(a.mode, verse.text, now - a.started_at);
    const passed = graded.passed && !timedOut && !suspicious;
    const result = timedOut ? 'timeout' : suspicious ? 'suspicious' : passed ? 'passed' : 'failed';

    const awards: { reason: string; amount: number }[] = [];
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('UPDATE attempts SET finished_at = ?, accuracy = ?, passed = ?, result = ?, flagged = ? WHERE id = ?')
        .run(now, graded.accuracy, passed ? 1 : 0, result, suspicious ? 'too_fast' : null, a.id);
      if (suspicious) {
        this.db.prepare('UPDATE users SET suspicious_count = suspicious_count + 1 WHERE id = ?').run(userId);
      }

      this.db
        .prepare(
          `INSERT INTO progress (user_id, verse_id, best_accuracy, attempts) VALUES (?, ?, ?, 1)
           ON CONFLICT(user_id, verse_id) DO UPDATE SET
             attempts = attempts + 1,
             best_accuracy = MAX(best_accuracy, excluded.best_accuracy)`,
        )
        .run(userId, verse.id, timedOut || suspicious ? 0 : graded.accuracy);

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
      throw new ApiError(409, `이미 최고 레벨(Level ${MAX_LEVEL})이에요. 복습과 대결로 실력을 지켜 주세요.`);
    }
    if (u.level >= SUBSCRIPTION.freeMaxTier && !this.subscription(u).active) {
      throw new ApiError(402, `무료 체험이 끝났어요. Level ${u.level + 1} 승급은 구독 후 이용할 수 있어요.`);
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
      .prepare('SELECT id, nickname, level, points, rating FROM users ORDER BY points DESC, level DESC, id ASC LIMIT ?')
      .all(limit) as { id: number; nickname: string; level: number; points: number; rating: number }[];
    const u = this.user(userId);
    return {
      period: 'all',
      entries: rows.map((r, i) => ({ rank: i + 1, ...r })),
      me: { rank: this.rankOf(u), id: u.id, nickname: u.nickname, level: u.level, points: u.points },
    };
  }

  // ---------- 2단계: 계정 연동 ----------

  /** 지금 계정에 이메일·비밀번호를 연결해, 기기를 바꿔도 로그인할 수 있게 한다. */
  linkAccount(userId: number, emailRaw: unknown, password: unknown) {
    const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, '이메일 형식이 올바르지 않습니다.');
    if (typeof password !== 'string' || password.length < 8) {
      throw new ApiError(400, '비밀번호는 8자 이상이어야 합니다.');
    }
    const taken = this.db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, userId);
    if (taken) throw new ApiError(409, '이미 다른 계정에 연결된 이메일입니다.');
    this.db
      .prepare(
        `UPDATE users SET email_verified = CASE WHEN email = ?1 THEN email_verified ELSE 0 END,
           email = ?1, password_hash = ?2 WHERE id = ?3`,
      )
      .run(email, hashPassword(password), userId);
    return this.me(userId);
  }

  /** 이메일 로그인. 새 토큰을 발급하므로 이전 기기는 로그아웃된다. */
  login(emailRaw: unknown, password: unknown) {
    const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
    const u = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!u || !u.password_hash || typeof password !== 'string' || !verifyPassword(password, u.password_hash)) {
      throw new ApiError(401, '이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    return this.startSession(u.id);
  }

  /** 본인 확인을 마친 사용자를 이 기기에 로그인시킨다. 이전 기기는 로그아웃된다. */
  startSession(userId: number) {
    const token = randomBytes(32).toString('hex');
    this.db.prepare('UPDATE users SET token_hash = ? WHERE id = ?').run(hashToken(token), userId);
    for (const listener of this.revokeListeners) listener(userId);
    return { token, user: this.me(userId) };
  }

  /**
   * 회원 탈퇴: 계정과 모든 기록(진도·시도·승급 시험·포인트·대결·성경퀴즈 기록)을 지운다.
   * 비밀번호가 있는 계정은 비밀번호를 다시 확인한다. 열려 있는 대결 연결도 끊는다.
   */
  deleteAccount(userId: number, password: unknown) {
    const u = this.user(userId);
    if (u.password_hash && (typeof password !== 'string' || !verifyPassword(password, u.password_hash))) {
      throw new ApiError(401, '비밀번호가 올바르지 않습니다.');
    }
    this.db.exec('BEGIN');
    try {
      for (const table of ['progress', 'attempts', 'promotion_tests', 'points_ledger', 'battle_players', 'password_resets', ...QUIZ_USER_TABLES]) {
        this.db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
      }
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    for (const listener of this.revokeListeners) listener(userId);
    return { ok: true };
  }

  // ---------- 2단계: 구독 (30일 무료 체험) ----------

  private subscription(u: UserRow) {
    const now = this.now();
    const trialEndsAt = u.created_at + SUBSCRIPTION.trialDays * DAY_MS;
    const paid = (u.subscription_until ?? 0) > now;
    const trial = now < trialEndsAt;
    if (this.options.freeAccess && !paid) {
      return { status: 'free', active: true, trialEndsAt, trialDaysLeft: 0, until: null, plan: null } as const;
    }
    return {
      status: paid ? 'active' : trial ? 'trial' : 'expired',
      active: paid || trial,
      trialEndsAt,
      trialDaysLeft: trial ? Math.ceil((trialEndsAt - now) / DAY_MS) : 0,
      until: paid ? u.subscription_until : null,
      plan: paid ? u.subscription_plan : null,
    } as const;
  }

  isEntitled(userId: number): boolean {
    return this.subscription(this.user(userId)).active;
  }

  plans() {
    return { plans: SUBSCRIPTION.plans, trialDays: SUBSCRIPTION.trialDays, devBilling: !!this.options.devBilling };
  }

  /**
   * 구독 결제 반영. 실제 앱스토어/플레이스토어 영수증 검증은 스토어 계정이 준비되면 연결한다.
   * 개발 환경에서는 provider 'dev'로 결제 없이 활성화할 수 있다(BILLING_DEV=1).
   */
  purchase(userId: number, body: { planId?: unknown; provider?: unknown; receipt?: unknown }) {
    const plan = SUBSCRIPTION.plans.find((p) => p.id === body.planId);
    if (!plan) throw new ApiError(400, '알 수 없는 요금제입니다.');
    if (body.provider !== 'dev') {
      throw new ApiError(501, '스토어 결제 검증은 아직 연결되지 않았습니다. (앱스토어/플레이스토어 등록 후 연결 예정)');
    }
    if (!this.options.devBilling) throw new ApiError(403, '개발용 결제가 꺼져 있습니다.');
    const u = this.user(userId);
    const base = Math.max(this.now(), u.subscription_until ?? 0);
    this.db
      .prepare('UPDATE users SET subscription_until = ?, subscription_plan = ? WHERE id = ?')
      .run(base + plan.days * DAY_MS, plan.id as PlanId, userId);
    return this.me(userId);
  }

  // ---------- 2단계: 대결 ----------

  /** 대결 참가 자격 확인 후 대결용 프로필을 돌려준다. */
  battleProfile(userId: number) {
    const u = this.user(userId);
    if (u.level < GAME_UNLOCK_LEVEL) throw new ApiError(403, `대결은 Level ${GAME_UNLOCK_LEVEL}부터 할 수 있어요.`);
    if (!this.subscription(u).active) throw new ApiError(402, '무료 체험이 끝났어요. 대결은 구독 후 이용할 수 있어요.');
    if (u.points < battleStake(u.level)) {
      throw new ApiError(409, `대결에 걸 포인트가 부족해요. (필요 ${battleStake(u.level)}P)`);
    }
    return { id: u.id, nickname: u.nickname, level: u.level, rating: u.rating, points: u.points };
  }

  /** 대결 시작: 참가자 모두에게서 판돈을 걷는다. */
  startBattle(kind: 'random' | 'room', teamSize: number, players: { userId: number; team: Team }[]) {
    const users = players.map((p) => ({ ...p, u: this.user(p.userId) }));
    const stake = battleStake(Math.min(...users.map((x) => x.u.level)));
    const poor = users.find((x) => x.u.points < stake);
    if (poor) throw new ApiError(409, `${poor.u.nickname}님의 포인트가 부족해 대결을 시작할 수 없어요. (필요 ${stake}P)`);
    const now = this.now();
    this.db.exec('BEGIN');
    try {
      const info = this.db
        .prepare('INSERT INTO battles (kind, team_size, stake, started_at) VALUES (?, ?, ?, ?)')
        .run(kind, teamSize, stake, now);
      const battleId = Number(info.lastInsertRowid);
      for (const x of users) {
        this.db
          .prepare('INSERT INTO battle_players (battle_id, user_id, team, rating_before) VALUES (?, ?, ?, ?)')
          .run(battleId, x.userId, x.team, x.u.rating);
        this.addPoints(x.userId, -stake, '대결 참가 (포인트 걸기)', now);
      }
      this.db.exec('COMMIT');
      return { battleId, stake };
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * 대결 종료 정산. 이긴 팀이 진 팀의 판돈을 나눠 갖고, 무승부면 돌려준다.
   * 레이팅은 팀 평균 레이팅 기준 Elo로 갱신한다.
   */
  finishBattle(
    battleId: number,
    winner: Team | null,
    score: { A: number; B: number },
    reason: string,
    forfeited: number[] = [],
  ) {
    const b = this.db.prepare('SELECT * FROM battles WHERE id = ?').get(battleId) as
      | { id: number; stake: number; finished_at: number | null }
      | undefined;
    if (!b || b.finished_at) throw new ApiError(409, '이미 끝난 대결입니다.');
    const players = this.db
      .prepare('SELECT user_id, team, rating_before FROM battle_players WHERE battle_id = ?')
      .all(battleId) as { user_id: number; team: Team; rating_before: number }[];
    const avg = (t: Team) => {
      const r = players.filter((p) => p.team === t).map((p) => p.rating_before);
      return r.reduce((s, x) => s + x, 0) / r.length;
    };
    const winners = players.filter((p) => p.team === winner);
    const losers = players.filter((p) => winner && p.team !== winner);
    const pot = losers.length * b.stake;
    const share = winners.length ? Math.floor(pot / winners.length) : 0;
    let remainder = pot - share * winners.length;
    const now = this.now();
    const results: { userId: number; team: Team; pointsDelta: number; ratingBefore: number; ratingAfter: number }[] = [];

    this.db.exec('BEGIN');
    try {
      for (const p of players) {
        let payout = 0;
        let reasonText = '';
        if (!winner) {
          payout = b.stake;
          reasonText = '대결 무승부 (포인트 반환)';
        } else if (p.team === winner) {
          payout = b.stake + share + remainder;
          remainder = 0;
          reasonText = '대결 승리';
        }
        if (payout) this.addPoints(p.user_id, payout, reasonText, now);
        const scoreFor = !winner ? 0.5 : p.team === winner ? 1 : 0;
        const opp: Team = p.team === 'A' ? 'B' : 'A';
        const ratingAfter = eloNext(p.rating_before, avg(opp), scoreFor);
        this.db.prepare('UPDATE users SET rating = ? WHERE id = ?').run(ratingAfter, p.user_id);
        const delta = payout - b.stake;
        this.db
          .prepare(
            'UPDATE battle_players SET rating_after = ?, points_delta = ?, forfeited = ? WHERE battle_id = ? AND user_id = ?',
          )
          .run(ratingAfter, delta, forfeited.includes(p.user_id) ? 1 : 0, battleId, p.user_id);
        results.push({ userId: p.user_id, team: p.team, pointsDelta: delta, ratingBefore: p.rating_before, ratingAfter });
      }
      this.db
        .prepare(
          'UPDATE battles SET finished_at = ?, winner_team = ?, score_a = ?, score_b = ?, end_reason = ? WHERE id = ?',
        )
        .run(now, winner, score.A, score.B, reason, battleId);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return results;
  }

  battleHistory(userId: number, limit = 20) {
    return this.db
      .prepare(
        `SELECT b.id, b.team_size AS teamSize, b.stake, b.winner_team AS winner, b.score_a AS scoreA,
                b.score_b AS scoreB, b.started_at AS startedAt, b.end_reason AS endReason,
                p.team, p.points_delta AS pointsDelta, p.rating_after AS ratingAfter
         FROM battle_players p JOIN battles b ON b.id = p.battle_id
         WHERE p.user_id = ? AND b.finished_at IS NOT NULL
         ORDER BY b.id DESC LIMIT ?`,
      )
      .all(userId, limit);
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [, saltHex, hashHex] = stored.split('$');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}
