// 실시간 대결 엔진 (암송 · 성경퀴즈): 랜덤 1:1 매칭, 방(1:1 · 2:2 · 3:3), 라운드 진행, 몰수패 처리
import { BATTLE, QUIZ_BATTLE, VERSES, grade, timeLimitSec, tooFast } from '@bm/core';
import type { QuizService } from './quiz';
import { ApiError, type Service, type Team } from './service';

export interface Conn {
  userId: number;
  send: (msg: object) => void;
}

export interface BattleOptions {
  intermissionMs?: number;
  /** 라운드 시간(ms)을 고정 (테스트용). 없으면 구절 길이로 계산 */
  roundTimeMs?: number;
  /** 입력 속도 검사 (테스트에서 끌 수 있음) */
  checkSpeed?: boolean;
  random?: () => number;
}

interface Profile {
  id: number;
  nickname: string;
  level: number;
  rating: number;
}

/** 한 라운드의 문제 */
interface BattleQuestion {
  id: string;
  timeLimitSec: number;
  /** round.start에 실어 보낼 내용 */
  payload: object;
  judge: (userId: number, answer: unknown, timeMs: number) => { passed: boolean; accuracy: number; suspicious: boolean };
  /** 라운드가 끝난 뒤 공개할 정답 */
  answer: object;
}

/** 대결 종목. 매칭·방·라운드 진행은 엔진이 맡고, 문제와 정산만 종목마다 다르다. */
export interface BattleGame {
  roundsToWin: number;
  maxRounds: number;
  intermissionMs: number;
  profile: (userId: number) => Profile;
  start: Service['startBattle'];
  finish: Service['finishBattle'];
  question: (minLevel: number, used: Set<string>, random: () => number) => BattleQuestion;
}

/** 암송 대결: 같은 구절의 첫 글자 입력 */
function verseGame(service: Service, checkSpeed: boolean): BattleGame {
  return {
    ...BATTLE,
    profile: (id) => service.battleProfile(id),
    start: (...a) => service.startBattle(...a),
    finish: (...a) => service.finishBattle(...a),
    question: (minLevel, used, random) => {
      let pool = VERSES.filter((v) => v.tier <= minLevel && !used.has(v.id));
      if (pool.length === 0) pool = VERSES.filter((v) => v.tier <= minLevel);
      const verse = pool[Math.floor(random() * pool.length)];
      return {
        id: verse.id,
        timeLimitSec: timeLimitSec(BATTLE.mode, verse.text, minLevel),
        payload: { mode: BATTLE.mode, verse: { id: verse.id, ref: verse.ref, text: verse.text, tier: verse.tier } },
        judge: (_userId, answer, timeMs) => {
          const input = Array.isArray(answer) ? answer.map(String) : typeof answer === 'string' ? answer : '';
          const g = grade(BATTLE.mode, verse.text, input);
          const suspicious = checkSpeed && g.passed && tooFast(BATTLE.mode, verse.text, timeMs);
          return { passed: g.passed, accuracy: g.accuracy, suspicious };
        },
        answer: { ref: verse.ref, text: verse.text },
      };
    },
  };
}

/** 성경퀴즈 대결: 같은 4지선다 문제를 먼저 맞히기. 틀리면 그 문제는 다시 답할 수 없다. */
export function quizGame(quiz: QuizService): BattleGame {
  return {
    ...QUIZ_BATTLE,
    profile: (id) => quiz.battleProfile(id),
    start: (...a) => quiz.startBattle(...a),
    finish: (...a) => quiz.finishBattle(...a),
    question: (...a) => quiz.battleQuestion(...a),
  };
}

interface Room {
  code: string;
  teamSize: number;
  hostId: number;
  players: Map<number, { profile: Profile; team: Team }>;
}

interface Submission {
  passed: boolean;
  accuracy: number;
  timeMs: number;
}

interface Round {
  n: number;
  question: BattleQuestion;
  startedAt: number;
  deadlineAt: number;
  submissions: Map<number, Submission>;
  timer: NodeJS.Timeout;
}

interface Match {
  id: number;
  kind: 'random' | 'room';
  teamSize: number;
  stake: number;
  minLevel: number;
  players: Map<number, { profile: Profile; team: Team; forfeited: boolean }>;
  score: { A: number; B: number };
  used: Set<string>;
  round: Round | null;
  nextTimer: NodeJS.Timeout | null;
  ended: boolean;
}

/** 라운드 마감 후 제출 유예 */
const GRACE_MS = 1000;

export class BattleManager {
  private conns = new Map<number, Conn>();
  private queue: { profile: Profile; joinedAt: number }[] = [];
  private rooms = new Map<string, Room>();
  private userRoom = new Map<number, string>();
  private userMatch = new Map<number, Match>();
  private game: BattleGame;
  private opts: Required<Omit<BattleOptions, 'roundTimeMs' | 'checkSpeed'>> & { roundTimeMs?: number };

  constructor(service: Service, options: BattleOptions = {}, game?: BattleGame) {
    this.game = game ?? verseGame(service, options.checkSpeed ?? true);
    this.opts = {
      intermissionMs: options.intermissionMs ?? this.game.intermissionMs,
      roundTimeMs: options.roundTimeMs,
      random: options.random ?? Math.random,
    };
  }

  // ---------- 연결 ----------

  connect(userId: number, send: (msg: object) => void): Conn {
    const conn = { userId, send };
    this.conns.set(userId, conn);
    send({ t: 'hello', userId });
    return conn;
  }

  disconnect(conn: Conn) {
    // 같은 사용자가 새로 접속하면서 끊긴 예전 연결은 무시
    if (this.conns.get(conn.userId) !== conn) return;
    this.conns.delete(conn.userId);
    this.leaveEverything(conn.userId, 'disconnected');
  }

  handle(conn: Conn, msg: any) {
    try {
      switch (msg?.t) {
        case 'queue.join':
          return this.joinQueue(conn.userId);
        case 'queue.leave':
          return this.leaveQueue(conn.userId, true);
        case 'room.create':
          return this.createRoom(conn.userId, Number(msg.teamSize));
        case 'room.join':
          return this.joinRoom(conn.userId, String(msg.code ?? ''));
        case 'room.team':
          return this.switchTeam(conn.userId, msg.team);
        case 'room.start':
          return this.startRoom(conn.userId);
        case 'room.leave':
          return this.leaveRoom(conn.userId);
        case 'round.progress':
          return this.progress(conn.userId, Number(msg.revealed), Number(msg.total));
        case 'round.submit':
          return this.submit(conn.userId, msg.answer);
        case 'leave_screen':
          return this.forfeit(conn.userId, 'left_screen');
        case 'match.leave':
          return this.forfeit(conn.userId, 'gave_up');
        default:
          throw new ApiError(400, '알 수 없는 요청입니다.');
      }
    } catch (e) {
      conn.send({ t: 'error', message: e instanceof ApiError ? e.message : '대결 서버 오류가 발생했습니다.' });
      if (!(e instanceof ApiError)) console.error(e);
    }
  }

  /** 대기열 매칭 시도 (주기적으로 호출) */
  tick() {
    this.tryMatch();
  }

  dispose() {
    for (const m of new Set(this.userMatch.values())) {
      if (m.round) clearTimeout(m.round.timer);
      if (m.nextTimer) clearTimeout(m.nextTimer);
    }
  }

  private send(userId: number, msg: object) {
    this.conns.get(userId)?.send(msg);
  }

  private busy(userId: number) {
    if (this.userMatch.has(userId)) throw new ApiError(409, '이미 대결 중이에요.');
    if (this.userRoom.has(userId)) throw new ApiError(409, '이미 대기실에 들어가 있어요.');
    if (this.queue.some((q) => q.profile.id === userId)) throw new ApiError(409, '이미 상대를 찾는 중이에요.');
  }

  private leaveEverything(userId: number, reason: string) {
    this.leaveQueue(userId, false);
    if (this.userRoom.has(userId)) this.leaveRoom(userId);
    if (this.userMatch.has(userId)) this.forfeit(userId, reason);
  }

  // ---------- 랜덤 1:1 매칭 ----------

  private joinQueue(userId: number) {
    this.busy(userId);
    const profile = this.game.profile(userId);
    this.queue.push({ profile, joinedAt: Date.now() });
    this.send(userId, { t: 'queue.waiting', rating: profile.rating });
    this.tryMatch();
  }

  private leaveQueue(userId: number, notify: boolean) {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.profile.id !== userId);
    if (notify && before !== this.queue.length) this.send(userId, { t: 'queue.left' });
  }

  /** 레이팅이 비슷한 사람끼리 매칭. 오래 기다릴수록 허용 범위가 넓어진다. */
  private tryMatch(): void {
    const now = Date.now();
    const window = (joinedAt: number) => 200 + 100 * Math.floor((now - joinedAt) / 10000);
    for (let i = 0; i < this.queue.length; i++) {
      for (let j = i + 1; j < this.queue.length; j++) {
        const a = this.queue[i];
        const b = this.queue[j];
        const diff = Math.abs(a.profile.rating - b.profile.rating);
        if (diff <= Math.max(window(a.joinedAt), window(b.joinedAt))) {
          this.queue = this.queue.filter((q) => q !== a && q !== b);
          this.startMatch('random', 1, [
            { profile: a.profile, team: 'A' },
            { profile: b.profile, team: 'B' },
          ]);
          return this.tryMatch();
        }
      }
    }
  }

  // ---------- 방 (친구·팀 대결) ----------

  private createRoom(userId: number, teamSize: number) {
    if (!(BATTLE.teamSizes as readonly number[]).includes(teamSize)) throw new ApiError(400, '팀 인원은 1~3명이에요.');
    this.busy(userId);
    const profile = this.game.profile(userId);
    let code: string;
    do {
      code = String(Math.floor(100000 + this.opts.random() * 900000));
    } while (this.rooms.has(code));
    const room: Room = { code, teamSize, hostId: userId, players: new Map([[userId, { profile, team: 'A' }]]) };
    this.rooms.set(code, room);
    this.userRoom.set(userId, code);
    this.broadcastRoom(room);
  }

  private joinRoom(userId: number, code: string) {
    const room = this.rooms.get(code.trim());
    if (!room) throw new ApiError(404, '방을 찾을 수 없어요. 코드를 확인해 주세요.');
    this.busy(userId);
    if (room.players.size >= room.teamSize * 2) throw new ApiError(409, '방이 가득 찼어요.');
    const profile = this.game.profile(userId);
    const countA = [...room.players.values()].filter((p) => p.team === 'A').length;
    room.players.set(userId, { profile, team: countA < room.teamSize ? 'A' : 'B' });
    this.userRoom.set(userId, room.code);
    this.broadcastRoom(room);
  }

  private switchTeam(userId: number, team: unknown) {
    const room = this.roomOf(userId);
    if (team !== 'A' && team !== 'B') throw new ApiError(400, '팀은 A 또는 B예요.');
    const count = [...room.players.values()].filter((p) => p.team === team).length;
    if (count >= room.teamSize) throw new ApiError(409, '그 팀은 가득 찼어요.');
    room.players.get(userId)!.team = team;
    this.broadcastRoom(room);
  }

  private startRoom(userId: number) {
    const room = this.roomOf(userId);
    if (room.hostId !== userId) throw new ApiError(403, '방장만 대결을 시작할 수 있어요.');
    const players = [...room.players.values()];
    const a = players.filter((p) => p.team === 'A').length;
    const b = players.filter((p) => p.team === 'B').length;
    if (a !== room.teamSize || b !== room.teamSize) {
      throw new ApiError(409, `양 팀이 ${room.teamSize}명씩 모여야 시작할 수 있어요.`);
    }
    this.rooms.delete(room.code);
    for (const id of room.players.keys()) this.userRoom.delete(id);
    this.startMatch('room', room.teamSize, players);
  }

  private leaveRoom(userId: number) {
    const code = this.userRoom.get(userId);
    if (!code) return;
    const room = this.rooms.get(code)!;
    room.players.delete(userId);
    this.userRoom.delete(userId);
    this.send(userId, { t: 'room.left' });
    if (room.players.size === 0) {
      this.rooms.delete(code);
      return;
    }
    if (room.hostId === userId) room.hostId = room.players.keys().next().value!;
    this.broadcastRoom(room);
  }

  private roomOf(userId: number): Room {
    const code = this.userRoom.get(userId);
    if (!code) throw new ApiError(409, '대기실에 있지 않아요.');
    return this.rooms.get(code)!;
  }

  private broadcastRoom(room: Room) {
    const state = {
      t: 'room.state',
      room: {
        code: room.code,
        teamSize: room.teamSize,
        hostId: room.hostId,
        players: [...room.players.values()].map((p) => ({ ...p.profile, team: p.team })),
      },
    };
    for (const id of room.players.keys()) this.send(id, state);
  }

  // ---------- 대결 진행 ----------

  private startMatch(kind: 'random' | 'room', teamSize: number, players: { profile: Profile; team: Team }[]) {
    let battle: { battleId: number; stake: number };
    try {
      battle = this.game.start(
        kind,
        teamSize,
        players.map((p) => ({ userId: p.profile.id, team: p.team })),
      );
    } catch (e) {
      const message = e instanceof ApiError ? e.message : '대결을 시작하지 못했어요.';
      for (const p of players) this.send(p.profile.id, { t: 'error', message });
      return;
    }
    const match: Match = {
      id: battle.battleId,
      kind,
      teamSize,
      stake: battle.stake,
      minLevel: Math.min(...players.map((p) => p.profile.level)),
      players: new Map(players.map((p) => [p.profile.id, { ...p, forfeited: false }])),
      score: { A: 0, B: 0 },
      used: new Set(),
      round: null,
      nextTimer: null,
      ended: false,
    };
    for (const p of players) this.userMatch.set(p.profile.id, match);
    this.broadcast(match, {
      t: 'match.start',
      matchId: match.id,
      kind,
      teamSize,
      stake: match.stake,
      roundsToWin: this.game.roundsToWin,
      maxRounds: this.game.maxRounds,
      players: players.map((p) => ({ ...p.profile, team: p.team })),
    });
    match.nextTimer = setTimeout(() => this.startRound(match), this.opts.intermissionMs);
  }

  private broadcast(match: Match, msg: object) {
    for (const id of match.players.keys()) this.send(id, msg);
  }

  private startRound(match: Match) {
    if (match.ended) return;
    match.nextTimer = null;
    const question = this.game.question(match.minLevel, match.used, this.opts.random);
    match.used.add(question.id);
    const n = (match.round?.n ?? 0) + 1;
    const limitMs = this.opts.roundTimeMs ?? question.timeLimitSec * 1000;
    const now = Date.now();
    const round: Round = {
      n,
      question,
      startedAt: now,
      deadlineAt: now + limitMs,
      submissions: new Map(),
      timer: setTimeout(() => this.endRound(match), limitMs + GRACE_MS),
    };
    match.round = round;
    // 이미 몰수패한 사람은 실패로 기록
    for (const [id, p] of match.players) {
      if (p.forfeited) round.submissions.set(id, { passed: false, accuracy: 0, timeMs: limitMs });
    }
    this.broadcast(match, {
      t: 'round.start',
      round: n,
      ...question.payload,
      timeLimitSec: Math.round(limitMs / 1000),
      deadlineAt: round.deadlineAt,
      serverNow: now,
      score: match.score,
    });
  }

  private progress(userId: number, revealed: number, total: number) {
    const match = this.userMatch.get(userId);
    if (!match?.round || match.round.submissions.has(userId)) return;
    const ratio = total > 0 ? Math.max(0, Math.min(1, revealed / total)) : 0;
    for (const id of match.players.keys()) {
      if (id !== userId) this.send(id, { t: 'round.progress', userId, ratio });
    }
  }

  private submit(userId: number, answer: unknown) {
    const match = this.userMatch.get(userId);
    if (!match || !match.round) throw new ApiError(409, '지금은 제출할 라운드가 없어요.');
    const round = match.round;
    if (round.submissions.has(userId)) throw new ApiError(409, '이번 라운드는 이미 제출했어요.');
    const now = Date.now();
    const timeMs = now - round.startedAt;
    const { suspicious, ...g } = round.question.judge(userId, answer, timeMs);
    const late = now > round.deadlineAt + GRACE_MS;
    const sub = { passed: g.passed && !late && !suspicious, accuracy: g.accuracy, timeMs };
    round.submissions.set(userId, sub);
    this.broadcast(match, { t: 'round.submitted', userId, passed: sub.passed, timeMs, suspicious });

    // 1:1은 먼저 정확하게 암송한 사람이 바로 라운드 승리
    const decided = match.teamSize === 1 && sub.passed;
    if (decided || round.submissions.size === match.players.size) this.endRound(match);
  }

  /** 라운드 승자: 통과한 인원이 많은 팀, 같으면 가장 빨리 통과한 사람의 팀 */
  private endRound(match: Match) {
    const round = match.round;
    if (!round || match.ended || match.nextTimer) return;
    clearTimeout(round.timer);
    const teamOf = (id: number) => match.players.get(id)!.team;
    const passes = { A: 0, B: 0 };
    let fastest: { team: Team; timeMs: number } | null = null;
    for (const [id, s] of round.submissions) {
      if (!s.passed) continue;
      passes[teamOf(id)]++;
      if (!fastest || s.timeMs < fastest.timeMs) fastest = { team: teamOf(id), timeMs: s.timeMs };
    }
    let winner: Team | null = null;
    if (passes.A !== passes.B) winner = passes.A > passes.B ? 'A' : 'B';
    else if (fastest) winner = fastest.team;
    if (winner) match.score[winner]++;

    this.broadcast(match, {
      t: 'round.end',
      round: round.n,
      winner,
      score: match.score,
      answer: round.question.answer,
      results: [...match.players.entries()].map(([id, p]) => {
        const s = round.submissions.get(id);
        return {
          userId: id,
          nickname: p.profile.nickname,
          team: p.team,
          submitted: !!s,
          passed: s?.passed ?? false,
          accuracy: s?.accuracy ?? 0,
          timeMs: s?.timeMs ?? null,
        };
      }),
    });

    const done =
      match.score.A >= this.game.roundsToWin || match.score.B >= this.game.roundsToWin || round.n >= this.game.maxRounds;
    if (done) {
      const w = match.score.A === match.score.B ? null : match.score.A > match.score.B ? 'A' : 'B';
      this.endMatch(match, w, 'completed');
    } else {
      match.nextTimer = setTimeout(() => this.startRound(match), this.opts.intermissionMs);
    }
  }

  /** 화면 이탈·연결 끊김·포기 → 몰수패 */
  private forfeit(userId: number, reason: string) {
    const match = this.userMatch.get(userId);
    if (!match || match.ended) return;
    const p = match.players.get(userId)!;
    if (p.forfeited) return;
    p.forfeited = true;
    this.userMatch.delete(userId);
    this.broadcast(match, { t: 'player.forfeit', userId, nickname: p.profile.nickname, reason });
    this.send(userId, { t: 'match.forfeited', reason });

    const alive = (t: Team) => [...match.players.values()].some((x) => x.team === t && !x.forfeited);
    if (!alive(p.team)) {
      // 팀 전원이 몰수패 → 상대 팀 승리
      return this.endMatch(match, p.team === 'A' ? 'B' : 'A', 'forfeit');
    }
    if (match.round && !match.nextTimer && !match.round.submissions.has(userId)) {
      match.round.submissions.set(userId, { passed: false, accuracy: 0, timeMs: Date.now() - match.round.startedAt });
      if (match.round.submissions.size === match.players.size) this.endRound(match);
    }
  }

  private endMatch(match: Match, winner: Team | null, reason: string) {
    if (match.ended) return;
    match.ended = true;
    if (match.round) clearTimeout(match.round.timer);
    if (match.nextTimer) clearTimeout(match.nextTimer);
    const forfeited = [...match.players.entries()].filter(([, p]) => p.forfeited).map(([id]) => id);
    const results = this.game.finish(match.id, winner, match.score, reason, forfeited);
    const msg = {
      t: 'match.end',
      matchId: match.id,
      winner,
      score: match.score,
      reason,
      stake: match.stake,
      results: results.map((r) => ({
        ...r,
        nickname: match.players.get(r.userId)!.profile.nickname,
        forfeited: forfeited.includes(r.userId),
      })),
    };
    // 몰수패한 사람에게도 결과를 알려준다
    for (const id of match.players.keys()) {
      this.send(id, msg);
      if (this.userMatch.get(id) === match) this.userMatch.delete(id);
    }
  }
}
