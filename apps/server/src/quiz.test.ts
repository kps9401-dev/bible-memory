import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { QUIZ, QUIZ_BATTLE, QUIZ_DIFFICULTY } from '@bm/core';
import { QUIZZES } from '@bm/core/src/quizzes';
import { createApp } from './app';
import { BattleManager, quizGame } from './battle';
import { QUIZ_USER_TABLES, openDb } from './db';
import { ApiError, Service } from './service';
import { attachBattleSocket } from './ws';

const DAY = 24 * 60 * 60 * 1000;
const answerOf = (question: string) => QUIZZES.find((q) => q.question === question)!.answer;

function setup(realClock = false) {
  let t = Date.UTC(2026, 11, 23, 1, 0, 0);
  const db = openDb(':memory:');
  const svc = new Service(db, () => (realClock ? Date.now() : t));
  const quiz = svc.quiz;
  const user = (name: string) => svc.register(name).user.id;
  /** 한 판을 끝까지 푼다. right(n)이 true면 정답 */
  const play = (uid: number, body: object, right: (n: number) => boolean = () => true, seconds = 0) => {
    const { sessionId } = quiz.start(uid, body);
    const asked: string[] = [];
    for (;;) {
      const r = quiz.next(uid, sessionId);
      if (r.done) return { sessionId, asked, result: r.result };
      const { n, question, choices } = r.question;
      asked.push(question);
      t += seconds * 1000;
      const correct = choices.indexOf(answerOf(question));
      quiz.answer(uid, sessionId, { n, choice: right(n) ? correct : (correct + 1) % choices.length });
    }
  };
  return { db, svc, quiz, user, play, advance: (ms: number) => (t += ms) };
}

const status = (code: number) => (e: unknown) => e instanceof ApiError && e.status === code;

test('레벨 퀴즈: 정답은 답한 뒤에만 공개, 난이도 점수와 빠른 정답 보너스', () => {
  const { quiz, user } = setup();
  const uid = user('다윗');
  const { sessionId, total } = quiz.start(uid, { kind: 'level' });
  assert.equal(total, QUIZ.questions);
  const r = quiz.next(uid, sessionId);
  assert.ok(!r.done);
  assert.ok(!('answer' in r.question));
  assert.equal(r.question.difficulty, 1);
  assert.equal(r.question.deadlineAt - r.question.serverNow, r.question.timeLimitSec * 1000);

  const a = quiz.answer(uid, sessionId, { n: 1, choice: r.question.choices.indexOf(answerOf(r.question.question)) });
  assert.equal(a.outcome, 'correct');
  assert.equal(a.points, QUIZ_DIFFICULTY[1].points * 1.5); // 바로 맞힘
  assert.equal(a.answer, answerOf(r.question.question));
  // 같은 문제에 두 번 답할 수 없다
  assert.throws(() => quiz.answer(uid, sessionId, { n: 1, choice: 0 }), status(409));
  // 남의 퀴즈는 볼 수 없다
  assert.throws(() => quiz.next(user('사울'), sessionId), status(404));
});

test('제한 시간은 서버가 판정: 늦은 정답은 시간 초과, 다시 불러와도 시간이 늘지 않는다', () => {
  const { quiz, user, advance } = setup();
  const uid = user('요나');
  const { sessionId } = quiz.start(uid, { kind: 'level' });
  const first = quiz.next(uid, sessionId);
  assert.ok(!first.done);
  advance(3000);
  const again = quiz.next(uid, sessionId);
  assert.ok(!again.done);
  assert.equal(again.question.n, 1);
  assert.equal(again.question.deadlineAt, first.question.deadlineAt);

  advance(60_000);
  const late = quiz.answer(uid, sessionId, {
    n: 1,
    choice: first.question.choices.indexOf(answerOf(first.question.question)),
  });
  assert.equal(late.outcome, 'timeout');
  assert.equal(late.points, 0);
  assert.equal(quiz.summary(uid).wrongNotes, 1);

  // 문제를 보고 답하지 않은 채 시간이 지나면 자동으로 다음 문제
  quiz.next(uid, sessionId);
  advance(60_000);
  const third = quiz.next(uid, sessionId);
  assert.ok(!third.done);
  assert.equal(third.question.n, 3);

  // 문제만 보고 나가서 새 판을 시작하면 그 문제는 오답
  quiz.start(uid, { kind: 'level' });
  assert.equal(quiz.summary(uid).wrongNotes, 3);
});

test('화면 이탈은 오답 처리', () => {
  const { quiz, user } = setup();
  const uid = user('롯의아내');
  const { sessionId } = quiz.start(uid, { kind: 'level' });
  quiz.next(uid, sessionId);
  assert.equal(quiz.answer(uid, sessionId, { n: 1, choice: null, reason: 'left_screen' }).outcome, 'left_screen');
});

test('오늘의 퀴즈: 모두 같은 문제, 하루 한 번, 완료·만점 보너스, 다음 날 새 문제', () => {
  const { quiz, user, play, advance } = setup();
  const [a, b] = [user('베드로'), user('요한')];
  const ra = play(a, { kind: 'daily' });
  const rb = play(b, { kind: 'daily' }, (n) => n !== 1);
  assert.deepEqual(ra.asked, rb.asked);
  assert.equal(ra.result.correct, 10);
  assert.equal(ra.result.bonus, QUIZ.dailyComplete + QUIZ.dailyPerfect);
  assert.equal(rb.result.bonus, QUIZ.dailyComplete);
  assert.equal(quiz.summary(a).daily.status, 'done');
  assert.equal(quiz.summary(a).score, ra.result.score);
  assert.throws(() => quiz.start(a, { kind: 'daily' }), status(409));
  // 결과를 다시 불러와도 보너스가 또 붙지 않는다
  quiz.next(a, ra.sessionId);
  assert.equal(quiz.summary(a).score, ra.result.score);

  advance(DAY);
  assert.equal(quiz.summary(a).daily.status, 'new');
  assert.notDeepEqual(play(a, { kind: 'daily' }).asked, ra.asked);
});

test('오늘의 퀴즈는 나갔다 와도 이어서 푼다', () => {
  const { quiz, user } = setup();
  const uid = user('느헤미야');
  const s = quiz.start(uid, { kind: 'daily' });
  quiz.next(uid, s.sessionId);
  quiz.answer(uid, s.sessionId, { n: 1, choice: 0 });
  assert.equal(quiz.summary(uid).daily.status, 'playing');
  assert.equal(quiz.start(uid, { kind: 'daily' }).sessionId, s.sessionId);
  const r = quiz.next(uid, s.sessionId);
  assert.ok(!r.done && r.question.n === 2);
});

test('오답 노트: 틀린 문제가 모이고 맞히면 빠지며, 점수는 절반', () => {
  const { quiz, user, play } = setup();
  const uid = user('도마');
  assert.throws(() => quiz.start(uid, { kind: 'review' }), status(409));
  play(uid, { kind: 'level' }, () => false);
  assert.equal(quiz.summary(uid).wrongNotes, 10);
  assert.equal(quiz.summary(uid).score, 0);
  const r = play(uid, { kind: 'review' });
  const full = r.asked.reduce((s, q) => s + QUIZ_DIFFICULTY[QUIZZES.find((x) => x.question === q)!.difficulty].points, 0);
  assert.equal(r.result.score, full * QUIZ.retryRatio);
  assert.equal(quiz.summary(uid).wrongNotes, 0);
});

test('주제별 퀴즈: 그 주제만, 못 맞힌 문제 먼저. 이미 맞힌 문제는 하루 한 번 작은 점수', () => {
  const { quiz, user, play, advance } = setup();
  const uid = user('솔로몬');
  const total = QUIZZES.filter((q) => q.category === 'basics').length;
  const seen = new Set<string>();
  for (let i = 0; i < Math.floor(total / 10); i++) for (const q of play(uid, { kind: 'category', category: 'basics' }).asked) seen.add(q);
  assert.equal(seen.size, Math.floor(total / 10) * 10); // 겹치지 않음
  for (const q of seen) assert.equal(QUIZZES.find((x) => x.question === q)!.category, 'basics');

  while (quiz.summary(uid).categories.find((c) => c.id === 'basics')!.solved < total) play(uid, { kind: 'category', category: 'basics' });
  assert.equal(play(uid, { kind: 'category', category: 'basics' }).result.score, 0); // 같은 날 반복
  advance(DAY);
  assert.equal(play(uid, { kind: 'category', category: 'basics' }).result.score, 10 * QUIZ.repeatPoints);
  assert.throws(() => quiz.start(uid, { kind: 'category', category: 'x' }), status(400));
});

test('퀴즈왕 순위: 주간·전체, 레벨업, 암송 포인트와는 별개', () => {
  const { svc, quiz, user, play, advance } = setup();
  const [a, b] = [user('바울'), user('바나바')];
  play(a, { kind: 'level' });
  assert.equal(quiz.summary(b).king!.nickname, '바울');
  assert.equal(quiz.summary(b).rank, null);
  assert.ok(quiz.summary(a).level >= 2);
  assert.equal(svc.me(a).points, 0);

  advance(8 * DAY);
  play(b, { kind: 'level' }, (n) => n <= 5);
  assert.deepEqual(quiz.leaderboard(a, 'week').entries.map((e) => e.nickname), ['바나바']);
  assert.equal(quiz.leaderboard(a, 'week').me.rank, null);
  assert.deepEqual(quiz.leaderboard(b, 'all').entries.map((e) => e.nickname), ['바울', '바나바']);
  assert.equal(quiz.leaderboard(b, 'battle').entries.length, 0);
});

function fakeConn(manager: BattleManager, userId: number) {
  const inbox: any[] = [];
  const waiters: { t: string; resolve: (m: any) => void }[] = [];
  const conn = manager.connect(userId, (msg: any) => {
    const w = waiters.findIndex((x) => x.t === msg.t);
    if (w >= 0) waiters.splice(w, 1)[0].resolve(msg);
    else inbox.push(msg);
  });
  return {
    send: (msg: object) => manager.handle(conn, msg),
    next: (t: string) => {
      const i = inbox.findIndex((m) => m.t === t);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`메시지 대기 시간 초과: ${t}`)), 2000);
        waiters.push({ t, resolve: (m) => (clearTimeout(timer), resolve(m)) });
      });
    },
  };
}

test('퀴즈 대결: 레벨 1부터 가능, 먼저 맞힌 사람이 1점, 4선승, 틀리면 그 문제는 끝', async () => {
  const { svc, quiz, user } = setup(true);
  const manager = new BattleManager(svc, { intermissionMs: 5 }, quizGame(quiz));
  const [a, b] = [user('다니엘'), user('에스겔')];
  const [ca, cb] = [fakeConn(manager, a), fakeConn(manager, b)];
  ca.send({ t: 'queue.join' });
  cb.send({ t: 'queue.join' });
  const start = await ca.next('match.start');
  assert.equal(start.stake, 0);
  assert.equal(start.roundsToWin, 4);
  const teamA = start.players.find((p: any) => p.id === a).team;
  for (let i = 1; i <= 4; i++) {
    const round = await ca.next('round.start');
    await cb.next('round.start');
    assert.ok(!JSON.stringify(round).includes('verseText') && !('answer' in round.quiz));
    const right = round.quiz.choices.indexOf(answerOf(round.quiz.question));
    cb.send({ t: 'round.submit', answer: (right + 1) % 4 });
    cb.send({ t: 'round.submit', answer: right }); // 다시 답해도 인정 안 됨
    assert.match((await cb.next('error')).message, /이미 제출/);
    ca.send({ t: 'round.submit', answer: right });
    const end = await ca.next('round.end');
    assert.equal(end.winner, teamA);
    assert.equal(end.answer.answer, answerOf(round.quiz.question));
  }
  const done = await cb.next('match.end');
  assert.equal(done.winner, teamA);
  assert.equal(quiz.summary(a).score, QUIZ_BATTLE.points.win);
  assert.equal(quiz.summary(b).score, QUIZ_BATTLE.points.lose);
  assert.equal(quiz.summary(a).rating, 1016);
  assert.equal(quiz.summary(a).wins, 1);
  assert.equal(quiz.summary(b).wrongNotes, 4);
  assert.equal(quiz.battleHistory(a).length, 1);
  assert.equal(quiz.leaderboard(a, 'battle').me.rank, 1);
  // 암송 대결 기록·레이팅에는 영향 없음
  assert.equal(svc.me(a).rating, 1000);
  manager.dispose();
});

test('퀴즈 대결 점수: 몰수패는 0점, 하루 받을 수 있는 횟수 제한', () => {
  const { quiz, user, advance } = setup();
  const [a, b] = [user('갈렙'), user('훌륭한훌')];
  const fight = (score = { A: 4, B: 0 }, reason = 'completed', left: number[] = []) => {
    const { battleId } = quiz.startBattle('room', 1, [
      { userId: a, team: 'A' },
      { userId: b, team: 'B' },
    ]);
    return quiz.finishBattle(battleId, 'A', score, reason, left).map((r) => r.pointsDelta);
  };
  assert.deepEqual(fight({ A: 0, B: 0 }, 'forfeit', [b]), [0, 0]); // 시작하자마자 나간 대결
  assert.deepEqual(fight({ A: 1, B: 0 }, 'forfeit', [b]), [QUIZ_BATTLE.points.win, 0]);
  for (let i = 1; i < QUIZ_BATTLE.rewardedPerDay; i++) fight();
  assert.equal(fight()[0], 0);
  advance(DAY);
  assert.equal(fight()[0], QUIZ_BATTLE.points.win);
});

test('회원 탈퇴 시 퀴즈 기록도 지운다', () => {
  const { db, svc, quiz, user, play } = setup();
  const [a, b] = [user('떠남'), user('남음')];
  play(a, { kind: 'daily' });
  const { battleId } = quiz.startBattle('room', 1, [{ userId: a, team: 'A' }, { userId: b, team: 'B' }]);
  quiz.finishBattle(battleId, 'A', { A: 4, B: 0 }, 'completed');
  svc.deleteAccount(a, undefined);
  for (const t of QUIZ_USER_TABLES) {
    assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).get(a) as { n: number }).n, 0, t);
  }
  assert.equal(quiz.battleHistory(b).length, 1);
});

test('HTTP·WebSocket: 퀴즈 API와 /ws?game=quiz 연결', async () => {
  const { svc, quiz } = setup(true);
  const server = createServer(createApp(svc));
  const wss = attachBattleSocket(server, svc, new BattleManager(svc), new BattleManager(svc, {}, quizGame(quiz)));
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  const { token } = svc.register('빌립');
  const call = async (method: string, path: string, body?: object) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/quiz${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  assert.equal((await call('GET', '')).body.level, 1);
  const s = await call('POST', '/sessions', { kind: 'level' });
  const q = await call('POST', `/sessions/${s.body.sessionId}/next`);
  assert.equal(q.body.question.n, 1);
  assert.equal((await call('POST', `/sessions/${s.body.sessionId}/answer`, { n: 1, choice: 0 })).status, 200);
  assert.equal((await call('GET', '/leaderboard?period=week')).status, 200);

  // 암송 대결은 Level 3부터지만 퀴즈 대결은 바로 대기열에 들어간다
  const first = (query: string) =>
    new Promise<string>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}${query}`);
      ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.t === 'hello') return ws.send(JSON.stringify({ t: 'queue.join' }));
        ws.close();
        resolve(m.t);
      });
    });
  assert.equal(await first('&game=quiz'), 'queue.waiting');
  assert.equal(await first(''), 'error');
  wss.close();
  server.close();
});
