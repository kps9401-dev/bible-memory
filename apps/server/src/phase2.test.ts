import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { initialsOf, getVerse } from '@bm/core';
import { createApp } from './app';
import { BattleManager } from './battle';
import { openDb } from './db';
import { ApiError, Service } from './service';
import { attachBattleSocket } from './ws';

const DAY = 24 * 60 * 60 * 1000;

function setup(options: { devBilling?: boolean } = {}, realClock = false) {
  let t = Date.UTC(2026, 10, 30, 1, 0, 0);
  const clock = { now: () => (realClock ? Date.now() : t), advance: (ms: number) => (t += ms) };
  const db = openDb(':memory:');
  const svc = new Service(db, clock.now, options);
  /** 대결 가능한 사용자 (Level 3, 500P) */
  const player = (name: string, level = 3, points = 500) => {
    const { token, user } = svc.register(name);
    db.prepare('UPDATE users SET level = ?, points = ? WHERE id = ?').run(level, points, user.id);
    return { id: user.id, token };
  };
  const points = (id: number) => svc.me(id).points;
  return { svc, db, clock, player, points };
}

// ---------------- 커닝 방지 ----------------

test('입력 속도 검사: 순식간에 낸 정답은 실패(의심) 처리', () => {
  const { svc, clock } = setup();
  const uid = svc.register('빠른손').user.id;
  const text = getVerse('요3:16')!.text;
  const a = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'certify' });
  clock.advance(500);
  const r = svc.submitAttempt(uid, a.attemptId, initialsOf(text).join(''));
  assert.equal(r.result, 'suspicious');
  assert.equal(r.passed, false);
  assert.equal(r.me.memorized, 0);

  // 연습은 검사하지 않음
  const p = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'practice' });
  assert.equal(svc.submitAttempt(uid, p.attemptId, initialsOf(text).join('')).passed, true);
});

// ---------------- 구독 ----------------

test('구독: 30일 무료 체험 후 3단계 이상·승급·대결 제한, 개발용 결제로 해제', () => {
  const { svc, db, clock } = setup({ devBilling: true });
  const uid = svc.register('체험러').user.id;
  db.prepare('UPDATE users SET level = 3, points = 500 WHERE id = ?').run(uid);
  assert.equal(svc.me(uid).subscription.status, 'trial');
  assert.equal(svc.me(uid).subscription.trialDaysLeft, 30);

  clock.advance(31 * DAY);
  assert.equal(svc.me(uid).subscription.status, 'expired');
  // 1~2단계 구절은 계속 무료
  assert.ok(svc.startAttempt(uid, { verseId: '요1:12', mode: 'initials', purpose: 'certify' }).attemptId);
  // 3단계 구절, 승급, 대결은 구독 필요
  assert.throws(
    () => svc.startAttempt(uid, { verseId: '잠3:5', mode: 'initials', purpose: 'certify' }),
    (e: ApiError) => e.status === 402,
  );
  assert.throws(() => svc.startPromotion(uid), (e: ApiError) => e.status === 402);
  assert.throws(() => svc.battleProfile(uid), (e: ApiError) => e.status === 402);

  // 실제 스토어 결제는 아직 연결 안 됨
  assert.throws(() => svc.purchase(uid, { planId: 'monthly', provider: 'apple' }), (e: ApiError) => e.status === 501);
  const me = svc.purchase(uid, { planId: 'monthly', provider: 'dev' });
  assert.equal(me.subscription.status, 'active');
  assert.equal(me.subscription.plan, 'monthly');
  assert.ok(svc.battleProfile(uid));
});

test('구독: 개발용 결제가 꺼져 있으면 거부', () => {
  const { svc } = setup();
  const uid = svc.register('결제자').user.id;
  assert.throws(() => svc.purchase(uid, { planId: 'yearly', provider: 'dev' }), (e: ApiError) => e.status === 403);
});

// ---------------- 계정 연동 ----------------

test('계정 연동: 이메일 연결 후 다른 기기에서 로그인', () => {
  const { svc } = setup();
  const { token, user } = svc.register('모세');
  assert.throws(() => svc.linkAccount(user.id, 'bad', '12345678'), (e: ApiError) => e.status === 400);
  assert.throws(() => svc.linkAccount(user.id, 'm@example.com', 'short'), (e: ApiError) => e.status === 400);
  assert.equal(svc.linkAccount(user.id, 'Moses@Example.com', 'password123').email, 'moses@example.com');

  assert.throws(() => svc.login('moses@example.com', 'wrong-pass'), (e: ApiError) => e.status === 401);
  const login = svc.login('MOSES@example.com', 'password123');
  assert.equal(login.user.id, user.id);
  assert.equal(svc.authenticate(login.token), user.id);
  // 이전 기기 토큰은 만료
  assert.throws(() => svc.authenticate(token), (e: ApiError) => e.status === 401);

  const other = svc.register('아론').user.id;
  assert.throws(() => svc.linkAccount(other, 'moses@example.com', 'password123'), (e: ApiError) => e.status === 409);
});

// ---------------- 정산 ----------------

test('대결 정산: 이긴 쪽이 판돈을 가져가고, 무승부는 반환, 레이팅 변동', () => {
  const { svc, player, points } = setup();
  const a = player('갈렙');
  const b = player('여호수아', 4);
  const { battleId, stake } = svc.startBattle('random', 1, [
    { userId: a.id, team: 'A' },
    { userId: b.id, team: 'B' },
  ]);
  assert.equal(stake, 20); // 낮은 레벨(3) 기준
  assert.equal(points(a.id), 480);
  const res = svc.finishBattle(battleId, 'A', { A: 3, B: 1 }, 'completed');
  assert.equal(points(a.id), 520);
  assert.equal(points(b.id), 480);
  assert.equal(res.find((r) => r.userId === a.id)!.ratingAfter, 1016);
  assert.equal(svc.me(b.id).rating, 984);
  assert.throws(() => svc.finishBattle(battleId, 'A', { A: 3, B: 1 }, 'completed'), (e: ApiError) => e.status === 409);

  const d = svc.startBattle('room', 1, [
    { userId: a.id, team: 'A' },
    { userId: b.id, team: 'B' },
  ]);
  svc.finishBattle(d.battleId, null, { A: 2, B: 2 }, 'completed');
  assert.equal(points(a.id), 520);
  assert.equal(svc.battleHistory(a.id).length, 2);
});

test('대결 시작: 포인트가 모자라면 거부', () => {
  const { svc, player } = setup();
  const a = player('부자');
  const b = player('가난', 3, 5);
  assert.throws(
    () => svc.startBattle('random', 1, [{ userId: a.id, team: 'A' }, { userId: b.id, team: 'B' }]),
    (e: ApiError) => e.status === 409,
  );
  assert.throws(() => svc.battleProfile(b.id), (e: ApiError) => e.status === 409);
});

// ---------------- 실시간 대결 엔진 ----------------

/** 메시지를 모아두고 원하는 메시지를 기다리는 가짜 연결 */
function fakeConn(manager: BattleManager, userId: number) {
  const inbox: any[] = [];
  const waiters: { t: string; resolve: (m: any) => void }[] = [];
  const conn = manager.connect(userId, (msg: any) => {
    const w = waiters.findIndex((x) => x.t === msg.t);
    if (w >= 0) waiters.splice(w, 1)[0].resolve(msg);
    else inbox.push(msg);
  });
  return {
    conn,
    send: (msg: object) => manager.handle(conn, msg),
    next: (t: string, timeoutMs = 2000) => {
      const i = inbox.findIndex((m) => m.t === t);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`메시지 대기 시간 초과: ${t}`)), timeoutMs);
        waiters.push({ t, resolve: (m) => (clearTimeout(timer), resolve(m)) });
      });
    },
    has: (t: string) => inbox.some((m) => m.t === t),
  };
}

const answerOf = (round: any) => initialsOf(round.verse.text).join('');

test('랜덤 1:1 대결: 매칭 → 먼저 정확히 암송한 사람이 라운드 승리 → 3선승', async () => {
  const { svc, player, points } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5, checkSpeed: false });
  const a = player('다니엘');
  const b = player('에스겔');
  const ca = fakeConn(manager, a.id);
  const cb = fakeConn(manager, b.id);

  ca.send({ t: 'queue.join' });
  await ca.next('queue.waiting');
  cb.send({ t: 'queue.join' });
  const start = await ca.next('match.start');
  await cb.next('match.start');
  assert.equal(start.stake, 20);
  assert.deepEqual(start.players.map((p: any) => p.team).sort(), ['A', 'B']);
  const teamA = start.players.find((p: any) => p.id === a.id).team;

  for (let i = 1; i <= 3; i++) {
    const round = await ca.next('round.start');
    await cb.next('round.start');
    assert.equal(round.round, i);
    // B는 틀리게, A는 정확하게
    cb.send({ t: 'round.submit', answer: '가나다' });
    ca.send({ t: 'round.submit', answer: answerOf(round) });
    const end = await ca.next('round.end');
    assert.equal(end.winner, teamA);
    assert.equal(end.score[teamA], i);
  }
  const done = await cb.next('match.end');
  assert.equal(done.winner, teamA);
  assert.equal(done.reason, 'completed');
  assert.equal(points(a.id), 520);
  assert.equal(points(b.id), 480);
  manager.dispose();
});

test('대결 중 화면 이탈 → 몰수패, 상대 승리', async () => {
  const { svc, player, points } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5, checkSpeed: false });
  const a = player('삼손');
  const b = player('들릴라');
  const ca = fakeConn(manager, a.id);
  const cb = fakeConn(manager, b.id);
  ca.send({ t: 'queue.join' });
  cb.send({ t: 'queue.join' });
  await ca.next('round.start');
  ca.send({ t: 'leave_screen' });
  const forfeited = await cb.next('player.forfeit');
  assert.equal(forfeited.reason, 'left_screen');
  const end = await cb.next('match.end');
  assert.equal(end.reason, 'forfeit');
  assert.equal(end.results.find((r: any) => r.userId === a.id).forfeited, true);
  assert.equal(points(b.id), 520);
  // 끊긴 쪽도 결과를 받는다
  assert.ok(await ca.next('match.end'));
  manager.dispose();
});

test('연결이 끊겨도 몰수패, 같은 사용자의 재접속은 예전 연결을 대체', async () => {
  const { svc, player } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5, checkSpeed: false });
  const a = player('나단');
  const b = player('다윗');
  const old = fakeConn(manager, a.id);
  const fresh = fakeConn(manager, a.id); // 새 연결
  manager.disconnect(old.conn); // 예전 연결 종료는 무시돼야 함
  const cb = fakeConn(manager, b.id);
  fresh.send({ t: 'queue.join' });
  cb.send({ t: 'queue.join' });
  await cb.next('round.start');
  manager.disconnect(cb.conn);
  const end = await fresh.next('match.end');
  assert.equal(end.reason, 'forfeit');
  manager.dispose();
});

test('라운드 시간 초과: 아무도 못 맞히면 무득점', async () => {
  const { svc, player } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5, roundTimeMs: 30, checkSpeed: false });
  const a = player('요나');
  const b = player('니느웨');
  const ca = fakeConn(manager, a.id);
  const cb = fakeConn(manager, b.id);
  ca.send({ t: 'queue.join' });
  cb.send({ t: 'queue.join' });
  await ca.next('round.start');
  const end = await ca.next('round.end', 3000);
  assert.equal(end.winner, null);
  assert.deepEqual(end.score, { A: 0, B: 0 });
  ca.send({ t: 'match.leave' });
  await cb.next('match.end');
  manager.dispose();
});

test('2:2 팀 대결 방: 코드로 입장 → 방장 시작 → 통과 인원이 많은 팀이 라운드 승리', async () => {
  const { svc, player, points } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5, checkSpeed: false });
  const users = ['베드로', '요한', '야고보', '안드레'].map((n) => player(n));
  const conns = users.map((u) => fakeConn(manager, u.id));

  conns[0].send({ t: 'room.create', teamSize: 2 });
  const created = await conns[0].next('room.state');
  const code = created.room.code;
  assert.match(code, /^\d{6}$/);

  // 인원 부족 상태에서 시작 불가
  conns[0].send({ t: 'room.start' });
  assert.match((await conns[0].next('error')).message, /2명씩/);

  for (const c of conns.slice(1)) c.send({ t: 'room.join', code });
  // 방장이 아니면 시작 불가
  conns[1].send({ t: 'room.start' });
  assert.match((await conns[1].next('error')).message, /방장/);

  conns[0].send({ t: 'room.start' });
  const start = await conns[0].next('match.start');
  assert.equal(start.teamSize, 2);
  const teamOf = (id: number) => start.players.find((p: any) => p.id === id).team;
  const teamA = users.filter((u) => teamOf(u.id) === 'A');

  for (let i = 0; i < 3; i++) {
    const round = await conns[0].next('round.start');
    for (const c of conns.slice(1)) await c.next('round.start');
    // A팀 두 명 모두 통과, B팀은 한 명만 통과
    users.forEach((u, k) => {
      const ok = teamOf(u.id) === 'A' || k === users.findIndex((x) => teamOf(x.id) === 'B');
      conns[k].send({ t: 'round.submit', answer: ok ? answerOf(round) : 'ㄱㄴ' });
    });
    const end = await conns[0].next('round.end');
    assert.equal(end.winner, 'A');
  }
  const done = await conns[0].next('match.end');
  assert.equal(done.winner, 'A');
  for (const u of teamA) assert.equal(points(u.id), 520);
  manager.dispose();
});

test('Level 3 미만은 대결 불가', async () => {
  const { svc, player } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5 });
  const low = player('새신자', 2);
  const c = fakeConn(manager, low.id);
  c.send({ t: 'queue.join' });
  assert.match((await c.next('error')).message, /Level 3/);
});

test('WebSocket: 토큰으로 접속하고 대기열에 들어간다', async () => {
  const { svc, player } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5 });
  const server = createServer(createApp(svc));
  const wss = attachBattleSocket(server, svc, manager);
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  const a = player('빌립');

  const bad = new WebSocket(`ws://127.0.0.1:${port}/ws?token=nope`);
  const code = await new Promise((r) => bad.on('close', (c) => r(c)));
  assert.equal(code, 4001);

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${a.token}`);
  const msgs: any[] = [];
  await new Promise<void>((resolve) => {
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      msgs.push(m);
      if (m.t === 'hello') ws.send(JSON.stringify({ t: 'queue.join' }));
      if (m.t === 'queue.waiting') resolve();
    });
  });
  assert.deepEqual(msgs.map((m) => m.t), ['hello', 'queue.waiting']);
  ws.close();
  wss.close();
  server.close();
});

test('WebSocket: 다른 기기에서 로그인하면 이전 기기의 대결 연결이 끊긴다', async () => {
  const { svc, player } = setup({}, true);
  const manager = new BattleManager(svc, { intermissionMs: 5 });
  const server = createServer(createApp(svc));
  const wss = attachBattleSocket(server, svc, manager);
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  const a = player('도마');
  svc.linkAccount(a.id, 'thomas@example.com', 'password123');

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${a.token}`);
  await new Promise<void>((resolve) => ws.on('message', () => resolve()));
  const closed = new Promise((r) => ws.on('close', (c, reason) => r([c, String(reason)])));
  svc.login('thomas@example.com', 'password123');
  assert.deepEqual(await closed, [4001, 'session_revoked']);
  assert.throws(() => svc.authenticate(a.token), (e: ApiError) => /다른 기기에서 로그인/.test(e.message));
  wss.close();
  server.close();
});

// ---------------- Level 6~10 ----------------

test('Level 9 → 10 승급: 330구절 인증 후 전체 타이핑 시험, 최고 레벨 이후 승급 불가', async () => {
  const { svc, db, clock } = setup();
  const uid = svc.register('바울사도').user.id;
  db.prepare('UPDATE users SET level = 9 WHERE id = ?').run(uid);
  const { VERSES, splitWords } = await import('@bm/core');
  const memorize = db.prepare(
    'INSERT INTO progress (user_id, verse_id, memorized_at, stage, due_at) VALUES (?, ?, ?, 0, ?)',
  );
  for (const v of VERSES.filter((x) => x.tier <= 9)) memorize.run(uid, v.id, clock.now(), clock.now() + DAY);
  assert.equal(svc.me(uid).memorized, 330);
  assert.deepEqual(svc.me(uid).nextLevel, { level: 10, required: 330, canPromote: true });

  // 9단계 구절 인증은 Level 9에서 가능, 10단계는 잠김
  assert.throws(
    () => svc.startAttempt(uid, { verseId: '골1:13-14', mode: 'full', purpose: 'certify' }),
    (e: ApiError) => e.status === 403,
  );

  const t = svc.startPromotion(uid);
  for (const q of t.questions) {
    const a = svc.startAttempt(uid, { verseId: q.verseId, mode: q.mode, purpose: 'promotion', testId: t.testId });
    clock.advance(a.timeLimitSec! * 500); // 제한 시간의 절반 동안 입력
    const answer =
      q.mode === 'full' ? a.verse.text : q.mode === 'initials' ? initialsOf(a.verse.text).join('') : splitWords(a.verse.text);
    svc.submitAttempt(uid, a.attemptId, answer);
  }
  const done = svc.finishPromotion(uid, t.testId);
  assert.equal(done.passed, true);
  assert.equal(done.me.level, 10);
  assert.equal(done.me.nextLevel, null);
  assert.throws(() => svc.startPromotion(uid), (e: ApiError) => e.status === 409);

  // Level 10: 연속 구절 인증 (전체 타이핑, 시간 제한이 더 빡빡함)
  const p = svc.startAttempt(uid, { verseId: '골1:13-14', mode: 'full', purpose: 'certify' });
  assert.ok(p.timeLimitSec! < 20 + 1.2 * p.verse.text.replace(/[^\p{L}\p{N}]/gu, '').length);
  clock.advance(p.timeLimitSec! * 500);
  assert.equal(svc.submitAttempt(uid, p.attemptId, p.verse.text).passed, true);
});

// ---------------- 음성 암송 ----------------

test('음성 암송 인증: 인식 결과(현대 표기)로 통과, 너무 빠르면 의심 처리', () => {
  const { svc, clock } = setup();
  const uid = svc.register('음성러').user.id;
  const a = svc.startAttempt(uid, { verseId: '요3:16', mode: 'voice', purpose: 'certify' });
  assert.ok(a.timeLimitSec! > 0);
  clock.advance(10_000);
  const heard = a.verse.text.replace('멸망치', '멸망치 ').replace('하심이니라', '하심이니라.');
  const r = svc.submitAttempt(uid, a.attemptId, heard);
  assert.equal(r.passed, true);
  assert.equal(r.me.memorized, 1);

  const b = svc.startAttempt(uid, { verseId: '시23:1', mode: 'voice', purpose: 'certify' });
  clock.advance(300);
  assert.equal(svc.submitAttempt(uid, b.attemptId, b.verse.text).result, 'suspicious');
});

test('회원 탈퇴: 계정과 기록을 모두 지우고, 이메일 계정은 비밀번호를 확인한다', () => {
  const { svc, db, player } = setup();
  const a = player('탈퇴자');
  const b = player('상대');
  svc.startBattle('random', 1, [
    { userId: a.id, team: 'A' },
    { userId: b.id, team: 'B' },
  ]);
  db.prepare('INSERT INTO points_ledger (user_id, amount, reason, created_at) VALUES (?, 10, ?, 0)').run(a.id, 'test');
  svc.linkAccount(a.id, 'bye@example.com', 'password123');

  assert.throws(() => svc.deleteAccount(a.id, 'wrong-pass'), (e: ApiError) => e.status === 401);
  const kicked: number[] = [];
  svc.onSessionRevoked((id) => kicked.push(id));
  assert.deepEqual(svc.deleteAccount(a.id, 'password123'), { ok: true });

  assert.deepEqual(kicked, [a.id]);
  assert.throws(() => svc.authenticate(a.token), (e: ApiError) => e.status === 401);
  for (const table of ['progress', 'attempts', 'promotion_tests', 'points_ledger', 'battle_players']) {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(a.id) as { n: number };
    assert.equal(row.n, 0, table);
  }
  // 상대방 계정과 기록은 그대로, 같은 이메일·닉네임으로 다시 가입할 수 있다
  assert.equal(svc.me(b.id).nickname, '상대');
  const again = svc.register('탈퇴자').user.id;
  assert.equal(svc.linkAccount(again, 'bye@example.com', 'password123').email, 'bye@example.com');

  // 이메일을 연결하지 않은 계정은 비밀번호 없이 지울 수 있다
  const c = player('닉네임만');
  assert.deepEqual(svc.deleteAccount(c.id, undefined), { ok: true });
});

test('전체 무료 개방: 체험이 끝나도 모든 기능을 쓸 수 있다', () => {
  const db = openDb(':memory:');
  let t = Date.UTC(2026, 10, 30, 1, 0, 0);
  const svc = new Service(db, () => t, { freeAccess: true });
  const { user } = svc.register('무료');
  t += 40 * DAY;
  const sub = svc.me(user.id).subscription;
  assert.equal(sub.status, 'free');
  assert.equal(sub.active, true);
  assert.equal(svc.isEntitled(user.id), true);
});
