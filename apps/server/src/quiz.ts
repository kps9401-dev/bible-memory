// 성경퀴즈: 문제 출제와 채점(서버 시계 기준), 점수·레벨, 오답 노트, 퀴즈왕 순위, 대결 기록
import {
  QUIZ,
  QUIZ_BATTLE,
  QUIZ_CATEGORIES,
  QUIZ_DAILY_MIX,
  QUIZ_DIFFICULTY,
  QUIZ_LEVELS,
  eloNext,
  getVerse,
  quizLevel,
  quizMix,
  quizTimeLimitSec,
  type QuizCategory,
  type QuizDifficulty,
  type QuizKind,
} from '@bm/core';
import { QUIZZES, getQuiz, type Quiz } from '@bm/core/src/quizzes';
import type { DB } from './db';
import { ApiError, kstDate, type Team } from './shared';

/** 네트워크 지연을 감안한 제출 유예 시간 */
const GRACE_MS = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;
const KINDS: QuizKind[] = ['daily', 'level', 'category', 'review'];

type Outcome = 'correct' | 'wrong' | 'timeout' | 'left_screen';

interface StatsRow {
  user_id: number;
  score: number;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  answered: number;
  correct: number;
}

interface ProgressRow {
  quiz_id: string;
  correct_count: number;
  wrong_count: number;
  in_wrong_note: number;
  last_at: number;
}

interface SessionRow {
  id: number;
  user_id: number;
  kind: QuizKind;
  items: string; // [{ id, choices }]
  idx: number;
  asked_at: number | null;
  deadline_at: number | null;
  correct: number;
  score: number;
  finished_at: number | null;
}

interface Item {
  id: string;
  choices: string[];
}

export class QuizService {
  constructor(
    private db: DB,
    private now: () => number = Date.now,
    private random: () => number = Math.random,
  ) {}

  // ---------- 내 정보 ----------

  private stats(userId: number): StatsRow {
    this.db.prepare('INSERT OR IGNORE INTO quiz_stats (user_id) VALUES (?)').run(userId);
    return this.db.prepare('SELECT * FROM quiz_stats WHERE user_id = ?').get(userId) as unknown as StatsRow;
  }

  private progress(userId: number): Map<string, ProgressRow> {
    const rows = this.db.prepare('SELECT * FROM quiz_progress WHERE user_id = ?').all(userId) as unknown as ProgressRow[];
    return new Map(rows.map((r) => [r.quiz_id, r]));
  }

  private levelInfo(score: number) {
    const l = quizLevel(score);
    const next = QUIZ_LEVELS.find((x) => x.level === l.level + 1) ?? null;
    return { level: l.level, title: l.title, levelScore: l.score, next };
  }

  summary(userId: number) {
    const s = this.stats(userId);
    const progress = this.progress(userId);
    const solved = (q: Quiz) => (progress.get(q.id)?.correct_count ?? 0) > 0;
    const daily = this.db
      .prepare(`SELECT * FROM quiz_sessions WHERE user_id = ? AND kind = 'daily' AND day = ?`)
      .get(userId, kstDate(this.now())) as unknown as SessionRow | undefined;
    const king = this.weekRows()[0];
    return {
      score: s.score,
      ...this.levelInfo(s.score),
      rank: s.score > 0 ? this.rankOf(userId, s.score) : null,
      rating: s.rating,
      wins: s.wins,
      losses: s.losses,
      draws: s.draws,
      answered: s.answered,
      correct: s.correct,
      solved: QUIZZES.filter(solved).length,
      total: QUIZZES.length,
      wrongNotes: [...progress.values()].filter((p) => p.in_wrong_note && getQuiz(p.quiz_id)).length,
      daily: {
        status: !daily ? 'new' : daily.finished_at ? 'done' : 'playing',
        correct: daily?.correct ?? 0,
        score: daily?.score ?? 0,
        total: QUIZ.questions,
      },
      king: king ? { id: king.id, nickname: king.nickname, score: king.score } : null,
      categories: QUIZ_CATEGORIES.map((c) => {
        const list = QUIZZES.filter((q) => q.category === c.id);
        return { ...c, total: list.length, solved: list.filter(solved).length };
      }),
    };
  }

  // ---------- 출제 ----------

  start(userId: number, body: { kind?: unknown; category?: unknown }) {
    const kind = body.kind as QuizKind;
    if (!KINDS.includes(kind)) throw new ApiError(400, '알 수 없는 퀴즈 종류입니다.');
    const category = body.category as QuizCategory;
    if (kind === 'category' && !QUIZ_CATEGORIES.some((c) => c.id === category)) {
      throw new ApiError(400, '알 수 없는 주제입니다.');
    }
    const now = this.now();
    const day = kind === 'daily' ? kstDate(now) : null;

    if (day) {
      const mine = this.db
        .prepare(`SELECT * FROM quiz_sessions WHERE user_id = ? AND kind = 'daily' AND day = ?`)
        .get(userId, day) as unknown as SessionRow | undefined;
      if (mine?.finished_at) throw new ApiError(409, '오늘의 퀴즈는 이미 풀었어요. 내일 새 문제로 만나요!');
      if (mine) return { sessionId: mine.id, kind, total: this.items(mine).length };
    }

    // 풀다 만 이전 판은 닫는다. 이미 본 문제는 시간 초과로 처리한다(문제만 보고 나가 찾아보기 방지).
    const open = this.db
      .prepare(`SELECT * FROM quiz_sessions WHERE user_id = ? AND finished_at IS NULL AND kind != 'daily'`)
      .all(userId) as unknown as SessionRow[];
    for (const s of open) {
      if (s.asked_at !== null) this.settle(s, null, 'timeout');
      this.db.prepare('UPDATE quiz_sessions SET finished_at = ?, asked_at = NULL WHERE id = ?').run(now, s.id);
    }

    const picked = this.pick(userId, kind, category, day);
    if (picked.length === 0) throw new ApiError(409, '오답 노트가 비어 있어요. 아주 잘하고 있어요!');
    const items: Item[] = picked.map((q) => ({ id: q.id, choices: this.choices(q) }));
    const info = this.db
      .prepare('INSERT INTO quiz_sessions (user_id, kind, day, items, started_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, kind, day, JSON.stringify(items), now);
    return { sessionId: Number(info.lastInsertRowid), kind, total: items.length };
  }

  private pick(userId: number, kind: QuizKind, category: QuizCategory, day: string | null): Quiz[] {
    if (day) {
      // 날짜로 정해지는 난수: 모두가 같은 문제를 받는다
      const rnd = seeded(day);
      return byMix(shuffle(QUIZZES, rnd), QUIZ_DAILY_MIX);
    }
    const progress = this.progress(userId);
    const pool = shuffle(QUIZZES, this.random);
    if (kind === 'review') return pool.filter((q) => progress.get(q.id)?.in_wrong_note).slice(0, QUIZ.questions);
    // 아직 못 맞힌 문제를 레벨에 맞는 난이도로 먼저 내고, 모자라면 오래전에 맞힌 문제로 채운다
    const all = kind === 'category' ? pool.filter((q) => q.category === category) : pool;
    const solvedAt = (q: Quiz) => {
      const p = progress.get(q.id);
      return p?.correct_count ? p.last_at : null;
    };
    const mix = quizMix(quizLevel(this.stats(userId).score).level);
    const fresh = byMix(all.filter((q) => solvedAt(q) === null), mix);
    const old = all.filter((q) => solvedAt(q) !== null).sort((x, y) => solvedAt(x)! - solvedAt(y)!);
    return [...fresh, ...old.slice(0, QUIZ.questions - fresh.length)];
  }

  private choices(q: Quiz): string[] {
    return q.type === 'ox' ? ['O', 'X'] : shuffle([q.answer, ...q.wrong], this.random);
  }

  private items(s: SessionRow): Item[] {
    return (JSON.parse(s.items) as Item[]).filter((i) => getQuiz(i.id));
  }

  private session(userId: number, id: number): SessionRow {
    const s = this.db.prepare('SELECT * FROM quiz_sessions WHERE id = ? AND user_id = ?').get(id, userId) as unknown as
      | SessionRow
      | undefined;
    if (!s) throw new ApiError(404, '퀴즈를 찾을 수 없습니다.');
    return s;
  }

  /** 다음 문제를 낸다. 답하지 않은 문제가 있으면 같은 문제를 남은 시간 그대로 다시 준다. */
  next(userId: number, sessionId: number) {
    let s = this.session(userId, sessionId);
    const now = this.now();
    if (!s.finished_at && s.asked_at !== null && now > s.deadline_at! + GRACE_MS) {
      this.settle(s, null, 'timeout');
      s = this.session(userId, sessionId);
    }
    const items = this.items(s);
    if (s.finished_at || s.idx >= items.length) return { done: true as const, result: this.finish(s) };

    const item = items[s.idx];
    const q = getQuiz(item.id)!;
    const limit = quizTimeLimitSec(q.difficulty, q.question);
    if (s.asked_at === null) {
      s.asked_at = now;
      s.deadline_at = now + limit * 1000;
      this.db.prepare('UPDATE quiz_sessions SET asked_at = ?, deadline_at = ? WHERE id = ?').run(now, s.deadline_at, s.id);
    }
    return {
      done: false as const,
      question: {
        n: s.idx + 1,
        total: items.length,
        type: q.type,
        difficulty: q.difficulty,
        category: q.category,
        question: q.question,
        choices: item.choices,
        timeLimitSec: limit,
        deadlineAt: s.deadline_at!,
        serverNow: now,
      },
      correct: s.correct,
      score: s.score,
    };
  }

  answer(userId: number, sessionId: number, body: { n?: unknown; choice?: unknown; reason?: unknown }) {
    const s = this.session(userId, sessionId);
    if (s.finished_at || s.asked_at === null || body.n !== s.idx + 1) throw new ApiError(409, '이미 끝난 문제입니다.');
    const item = this.items(s)[s.idx];
    const choice = typeof body.choice === 'number' ? (item.choices[body.choice] ?? null) : null;
    const late = this.now() > s.deadline_at! + GRACE_MS;
    const forced: Outcome | undefined =
      body.reason === 'left_screen' ? 'left_screen' : late || choice === null ? 'timeout' : undefined;
    const before = this.stats(userId).score;
    const r = this.settle(s, choice, forced);

    const after = this.session(userId, sessionId);
    const last = after.idx >= this.items(after).length;
    const result = last ? this.finish(after) : null;
    const score = this.stats(userId).score;
    return {
      ...r,
      ...reveal(getQuiz(item.id)!),
      answerIndex: item.choices.indexOf(getQuiz(item.id)!.answer),
      levelUp: quizLevel(score).level > quizLevel(before).level ? this.levelInfo(score) : null,
      result,
    };
  }

  /** 문제 하나를 채점해 기록한다 */
  private settle(s: SessionRow, choice: string | null, forced?: Outcome) {
    const q = getQuiz(this.items(s)[s.idx].id)!;
    const now = this.now();
    const outcome: Outcome = forced ?? (choice === q.answer ? 'correct' : 'wrong');
    const ok = outcome === 'correct';
    const p = this.db
      .prepare('SELECT * FROM quiz_progress WHERE user_id = ? AND quiz_id = ?')
      .get(s.user_id, q.id) as unknown as ProgressRow | undefined;

    let points = 0;
    if (ok) {
      const base = QUIZ_DIFFICULTY[q.difficulty].points;
      if (p?.correct_count) points = kstDate(p.last_at) === kstDate(now) ? 0 : QUIZ.repeatPoints;
      else if (p?.wrong_count) points = Math.round(base * QUIZ.retryRatio);
      else {
        const left = Math.max(0, Math.min(1, (s.deadline_at! - now) / (s.deadline_at! - s.asked_at!)));
        points = base + Math.round(base * QUIZ.speedBonus * left);
      }
    }
    this.tx(() => {
      this.record(s.user_id, q.id, ok, now);
      this.db
        .prepare('UPDATE quiz_stats SET answered = answered + 1, correct = correct + ? WHERE user_id = ?')
        .run(ok ? 1 : 0, s.user_id);
      this.db
        .prepare(
          `UPDATE quiz_sessions SET idx = idx + 1, asked_at = NULL, deadline_at = NULL,
             correct = correct + ?, score = score + ? WHERE id = ?`,
        )
        .run(ok ? 1 : 0, points, s.id);
      if (points) this.addScore(s.user_id, points, `퀴즈 정답 ${q.id}`, now);
    });
    return { outcome, points };
  }

  /** 맞히면 오답 노트에서 빼고, 틀리면 오답 노트에 넣는다 */
  private record(userId: number, quizId: string, ok: boolean, now: number) {
    this.stats(userId);
    this.db
      .prepare(
        `INSERT INTO quiz_progress (user_id, quiz_id, correct_count, wrong_count, in_wrong_note, last_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, quiz_id) DO UPDATE SET
           correct_count = correct_count + excluded.correct_count,
           wrong_count = wrong_count + excluded.wrong_count,
           in_wrong_note = excluded.in_wrong_note,
           last_at = excluded.last_at`,
      )
      .run(userId, quizId, ok ? 1 : 0, ok ? 0 : 1, ok ? 0 : 1, now);
  }

  private finish(s: SessionRow) {
    const total = this.items(s).length;
    let bonus = 0;
    if (!s.finished_at) {
      if (s.kind === 'daily') bonus = QUIZ.dailyComplete + (s.correct === total ? QUIZ.dailyPerfect : 0);
      const now = this.now();
      this.tx(() => {
        this.db
          .prepare('UPDATE quiz_sessions SET finished_at = ?, score = score + ?, bonus = ? WHERE id = ?')
          .run(now, bonus, bonus, s.id);
        if (bonus) this.addScore(s.user_id, bonus, '오늘의 퀴즈 완료', now);
      });
    }
    const row = this.db.prepare('SELECT correct, score, bonus FROM quiz_sessions WHERE id = ?').get(s.id) as {
      correct: number;
      score: number;
      bonus: number;
    };
    return { kind: s.kind, total, ...row, me: this.summary(s.user_id) };
  }

  // ---------- 점수 / 퀴즈왕 순위 ----------

  private addScore(userId: number, amount: number, reason: string, at: number) {
    this.db
      .prepare('INSERT INTO quiz_ledger (user_id, amount, reason, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, amount, reason, at);
    this.db.prepare('UPDATE quiz_stats SET score = score + ? WHERE user_id = ?').run(amount, userId);
  }

  private rankOf(userId: number, score: number): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM quiz_stats WHERE score > ? OR (score = ? AND user_id < ?)')
      .get(score, score, userId) as { n: number };
    return r.n + 1;
  }

  private weekRows() {
    return this.db
      .prepare(
        `SELECT u.id, u.nickname, s.score AS total, SUM(l.amount) AS score
         FROM quiz_ledger l JOIN users u ON u.id = l.user_id JOIN quiz_stats s ON s.user_id = u.id
         WHERE l.created_at >= ? GROUP BY u.id ORDER BY score DESC, u.id ASC`,
      )
      .all(this.now() - 7 * DAY_MS) as { id: number; nickname: string; total: number; score: number }[];
  }

  /** 퀴즈왕 순위: week(최근 7일) · all(누적 점수) · battle(대결 레이팅) */
  leaderboard(userId: number, period: unknown, limit = 50) {
    const kind = period === 'all' || period === 'battle' ? period : 'week';
    const rows =
      kind === 'week'
        ? this.weekRows()
        : (this.db
            .prepare(
              kind === 'all'
                ? `SELECT u.id, u.nickname, s.score AS total, s.score FROM quiz_stats s JOIN users u ON u.id = s.user_id
                   WHERE s.score > 0 ORDER BY s.score DESC, u.id ASC`
                : `SELECT u.id, u.nickname, s.score AS total, s.rating AS score FROM quiz_stats s JOIN users u ON u.id = s.user_id
                   WHERE s.wins + s.losses + s.draws > 0 ORDER BY s.rating DESC, u.id ASC`,
            )
            .all() as { id: number; nickname: string; total: number; score: number }[]);
    const ranked = rows.map((r, i) => ({
      rank: i + 1,
      id: r.id,
      nickname: r.nickname,
      level: quizLevel(r.total).level,
      score: r.score,
    }));
    const u = this.db.prepare('SELECT nickname FROM users WHERE id = ?').get(userId) as { nickname: string };
    const s = this.stats(userId);
    return {
      period: kind,
      entries: ranked.slice(0, limit),
      me: ranked.find((r) => r.id === userId) ?? {
        rank: null,
        id: userId,
        nickname: u.nickname,
        level: quizLevel(s.score).level,
        score: kind === 'battle' ? s.rating : 0,
      },
    };
  }

  // ---------- 대결 ----------

  battleProfile(userId: number) {
    const u = this.db.prepare('SELECT id, nickname FROM users WHERE id = ?').get(userId) as
      | { id: number; nickname: string }
      | undefined;
    if (!u) throw new ApiError(404, '사용자를 찾을 수 없습니다.');
    const s = this.stats(userId);
    return { id: u.id, nickname: u.nickname, level: quizLevel(s.score).level, rating: s.rating };
  }

  /** 대결 문제: 찍기를 줄이려고 4지선다만 낸다 */
  battleQuestion(minLevel: number, used: Set<string>, random: () => number) {
    const mix = quizMix(minLevel);
    let r = random() * QUIZ.questions;
    let difficulty: QuizDifficulty = 1;
    for (const d of [1, 2, 3, 4] as const) {
      difficulty = d;
      r -= mix[d];
      if (r < 0) break;
    }
    const pool = QUIZZES.filter((q) => q.type === 'choice' && q.difficulty === difficulty && !used.has(q.id));
    const q = pool[Math.floor(random() * pool.length)];
    const choices = shuffle([q.answer, ...q.wrong], random);
    return {
      id: q.id,
      timeLimitSec: quizTimeLimitSec(q.difficulty, q.question),
      payload: {
        quiz: { question: q.question, choices, difficulty: q.difficulty, category: q.category },
      },
      judge: (userId: number, answer: unknown) => {
        const passed = typeof answer === 'number' && choices[answer] === q.answer;
        // 틀린 문제는 오답 노트로. 맞힌 문제는 혼자 풀 때 점수를 받을 수 있게 남겨 둔다.
        if (!passed) this.record(userId, q.id, false, this.now());
        return { passed, accuracy: passed ? 1 : 0, suspicious: false };
      },
      answer: reveal(q),
    };
  }

  startBattle(kind: 'random' | 'room', teamSize: number, players: { userId: number; team: Team }[]) {
    return this.tx(() => {
      const info = this.db
        .prepare('INSERT INTO quiz_battles (kind, team_size, started_at) VALUES (?, ?, ?)')
        .run(kind, teamSize, this.now());
      const battleId = Number(info.lastInsertRowid);
      for (const p of players) {
        this.db
          .prepare('INSERT INTO quiz_battle_players (battle_id, user_id, team, rating_before) VALUES (?, ?, ?, ?)')
          .run(battleId, p.userId, p.team, this.stats(p.userId).rating);
      }
      return { battleId, stake: 0 };
    });
  }

  finishBattle(
    battleId: number,
    winner: Team | null,
    score: { A: number; B: number },
    reason: string,
    forfeited: number[] = [],
  ) {
    const now = this.now();
    const players = this.db
      .prepare('SELECT user_id, team, rating_before FROM quiz_battle_players WHERE battle_id = ?')
      .all(battleId) as { user_id: number; team: Team; rating_before: number }[];
    const avg = (t: Team) => {
      const r = players.filter((p) => p.team === t).map((p) => p.rating_before);
      return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 1000;
    };
    return this.tx(() => {
      const done = this.db
        .prepare(
          `UPDATE quiz_battles SET finished_at = ?, winner_team = ?, score_a = ?, score_b = ?, end_reason = ?
           WHERE id = ? AND finished_at IS NULL`,
        )
        .run(now, winner, score.A, score.B, reason, battleId);
      if (!done.changes) throw new ApiError(409, '이미 끝난 대결입니다.');
      return players.map((p) => {
        const outcome = !winner ? 'draw' : p.team === winner ? 'win' : 'lose';
        const left = forfeited.includes(p.user_id);
        const today = this.rewardedToday(p.user_id, now);
        // 상대가 바로 나가서 이긴 대결로 점수를 쌓지 못하게, 한 문제도 겨루지 않았으면 점수가 없다
        const played = score.A + score.B > 0 || reason === 'completed';
        const points = left || !played || today >= QUIZ_BATTLE.rewardedPerDay ? 0 : QUIZ_BATTLE.points[outcome];
        const ratingAfter = eloNext(
          p.rating_before,
          avg(p.team === 'A' ? 'B' : 'A'),
          outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0,
        );
        this.stats(p.user_id);
        this.db
          .prepare('UPDATE quiz_stats SET rating = ?, wins = wins + ?, losses = losses + ?, draws = draws + ? WHERE user_id = ?')
          .run(ratingAfter, outcome === 'win' ? 1 : 0, outcome === 'lose' ? 1 : 0, outcome === 'draw' ? 1 : 0, p.user_id);
        this.db
          .prepare(
            'UPDATE quiz_battle_players SET rating_after = ?, points_delta = ?, forfeited = ? WHERE battle_id = ? AND user_id = ?',
          )
          .run(ratingAfter, points, left ? 1 : 0, battleId, p.user_id);
        if (points) this.addScore(p.user_id, points, '퀴즈 대결', now);
        return { userId: p.user_id, team: p.team, pointsDelta: points, ratingBefore: p.rating_before, ratingAfter };
      });
    });
  }

  private rewardedToday(userId: number, now: number): number {
    const dayStart = Date.parse(`${kstDate(now)}T00:00:00+09:00`);
    const r = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM quiz_battle_players p JOIN quiz_battles b ON b.id = p.battle_id
         WHERE p.user_id = ? AND p.points_delta > 0 AND b.finished_at >= ?`,
      )
      .get(userId, dayStart) as { n: number };
    return r.n;
  }

  battleHistory(userId: number, limit = 20) {
    return this.db
      .prepare(
        `SELECT b.id, b.team_size AS teamSize, b.winner_team AS winner, b.score_a AS scoreA, b.score_b AS scoreB,
                b.started_at AS startedAt, b.end_reason AS endReason,
                p.team, p.points_delta AS pointsDelta, p.rating_after AS ratingAfter
         FROM quiz_battle_players p JOIN quiz_battles b ON b.id = p.battle_id
         WHERE p.user_id = ? AND b.finished_at IS NOT NULL ORDER BY b.id DESC LIMIT ?`,
      )
      .all(userId, limit);
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

/** 답한 뒤에만 보여 주는 정답과 근거 */
function reveal(q: Quiz) {
  return {
    answer: q.answer,
    ref: q.ref ?? null,
    text: q.verseText ?? null,
    note: q.note ?? null,
    /** 암송 구절 400개에 있는 말씀이면 암송 화면으로 이어 준다 */
    memorizeId: q.verseId && getVerse(q.verseId) ? q.verseId : null,
  };
}

/** 난이도 구성대로 고르고, 모자라면 남은 문제 중 쉬운 것부터 채운다. 쉬운 문제부터 낸다. */
function byMix(pool: Quiz[], mix: Record<QuizDifficulty, number>): Quiz[] {
  const picked = ([1, 2, 3, 4] as const).flatMap((d) => pool.filter((q) => q.difficulty === d).slice(0, mix[d]));
  const rest = pool.filter((q) => !picked.includes(q)).sort((a, b) => a.difficulty - b.difficulty);
  return [...picked, ...rest.slice(0, QUIZ.questions - picked.length)].sort((a, b) => a.difficulty - b.difficulty);
}

function shuffle<T>(arr: readonly T[], random: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 문자열로 정해지는 난수 (mulberry32) */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
