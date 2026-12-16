import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { VERSES, initialsOf, splitWords, type DrillMode } from '@bm/core';
import { createApp } from './app';
import { openDb } from './db';
import { ApiError, Service } from './service';

const DAY = 24 * 60 * 60 * 1000;

let current: { advance: (ms: number) => number };

function setup(options: { devBilling?: boolean } = {}) {
  let t = Date.UTC(2026, 10, 30, 1, 0, 0); // 2026-11-30 10:00 KST
  const clock = { now: () => t, advance: (ms: number) => (t += ms) };
  current = clock;
  const svc = new Service(openDb(':memory:'), clock.now, options);
  return { svc, clock };
}

/** 사람이 입력하는 시간만큼 시계를 진행 (입력 속도 검사 통과용) */
const typingPause = () => current.advance(20_000);

/** 정답 입력 만들기 */
function perfectAnswer(mode: DrillMode, text: string): string | string[] {
  if (mode === 'order') return splitWords(text);
  if (mode === 'initials') return initialsOf(text).join('');
  return text;
}

function certify(svc: Service, uid: number, verseId: string, mode: DrillMode) {
  const v = VERSES.find((x) => x.id === verseId)!;
  const a = svc.startAttempt(uid, { verseId, mode, purpose: 'certify' });
  typingPause();
  return svc.submitAttempt(uid, a.attemptId, perfectAnswer(mode, v.text));
}

test('회원가입: 닉네임 검증과 중복 방지', () => {
  const { svc } = setup();
  const { token, user } = svc.register('다윗');
  assert.equal(svc.authenticate(token), user.id);
  assert.equal(user.level, 1);
  assert.throws(() => svc.register('다윗'), (e: ApiError) => e.status === 409);
  assert.throws(() => svc.register('a'), (e: ApiError) => e.status === 400);
  assert.throws(() => svc.authenticate('nope'), (e: ApiError) => e.status === 401);
});

test('암송 인증: 포인트 + 연속 출석 보너스, 잠긴 구절과 약한 모드는 거부', () => {
  const { svc } = setup();
  const uid = svc.register('한나').user.id;

  const r = certify(svc, uid, '창1:1', 'order');
  assert.equal(r.passed, true);
  assert.equal(r.pointsAwarded, 10 + 5); // 인증 10 + 1일차 보너스 5
  assert.equal(r.me.memorized, 1);

  // 같은 날 두 번째 인증은 보너스 없음
  assert.equal(certify(svc, uid, '시23:1', 'initials').pointsAwarded, 10);

  // 2단계 구절은 Level 1에서 잠김
  assert.throws(
    () => svc.startAttempt(uid, { verseId: '요1:12', mode: 'initials', purpose: 'certify' }),
    (e: ApiError) => e.status === 403,
  );
  // 이미 인증한 구절 재인증 거부
  assert.throws(() => certify(svc, uid, '창1:1', 'order'), (e: ApiError) => e.status === 409);
  // 5단계 구절은 전체 타이핑만 인증 가능 (모드 검사가 먼저)
  assert.throws(
    () => svc.startAttempt(uid, { verseId: '시1:1', mode: 'initials', purpose: 'certify' }),
    (e: ApiError) => e.status === 400,
  );
});

test('연습 모드는 시간 제한·포인트 없음, 틀리면 인증 안 됨', () => {
  const { svc } = setup();
  const uid = svc.register('나오미').user.id;
  const p = svc.startAttempt(uid, { verseId: '요3:16', mode: 'full', purpose: 'practice' });
  assert.equal(p.deadlineAt, null);
  const r = svc.submitAttempt(uid, p.attemptId, VERSES.find((v) => v.id === '요3:16')!.text);
  assert.equal(r.passed, true);
  assert.equal(r.pointsAwarded, 0);
  assert.equal(r.me.memorized, 0);

  const a = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'certify' });
  const bad = svc.submitAttempt(uid, a.attemptId, '하세이');
  assert.equal(bad.passed, false);
  assert.equal(bad.me.memorized, 0);
});

test('시간 초과와 화면 이탈은 실패', () => {
  const { svc, clock } = setup();
  const uid = svc.register('사무엘').user.id;
  const a = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'certify' });
  clock.advance((a.timeLimitSec! + 5) * 1000);
  const r = svc.submitAttempt(uid, a.attemptId, initialsOf(VERSES.find((v) => v.id === '요3:16')!.text).join(''));
  assert.equal(r.result, 'timeout');
  assert.equal(r.passed, false);

  const b = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'certify' });
  assert.deepEqual(svc.abortAttempt(uid, b.attemptId, 'left_screen'), { result: 'left_screen' });
  assert.throws(() => svc.submitAttempt(uid, b.attemptId, 'x'), (e: ApiError) => e.status === 409);
});

test('복습: 하루 뒤 복습 가능, 성공하면 주기 증가', () => {
  const { svc, clock } = setup();
  const uid = svc.register('엘리야').user.id;
  certify(svc, uid, '요3:16', 'initials');
  assert.throws(
    () => svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'review' }),
    (e: ApiError) => e.status === 409,
  );
  clock.advance(DAY + 1000);
  assert.equal(svc.me(uid).dueReviews, 1);
  const a = svc.startAttempt(uid, { verseId: '요3:16', mode: 'initials', purpose: 'review' });
  typingPause();
  const r = svc.submitAttempt(uid, a.attemptId, perfectAnswer('initials', a.verse.text));
  assert.equal(r.passed, true);
  assert.equal(r.pointsAwarded, 3 + 10); // 복습 3 + 연속 2일차 보너스 10
  assert.equal(r.me.streak, 2);
  const v = svc.verses(uid).find((x) => x.id === '요3:16')!;
  assert.equal(v.stage, 1);
  assert.equal(v.status, 'memorized');
});

test('승급 시험: 10구절 인증 후 응시, 통과하면 Level 2와 200포인트', () => {
  const { svc } = setup();
  const uid = svc.register('여호수아').user.id;
  assert.throws(() => svc.startPromotion(uid), (e: ApiError) => e.status === 409);

  for (const v of VERSES.filter((x) => x.tier === 1)) certify(svc, uid, v.id, 'order');
  assert.equal(svc.me(uid).nextLevel?.canPromote, true);

  const test1 = svc.startPromotion(uid);
  assert.equal(test1.questions.length, 10);
  // 8문제만 맞히고 2문제는 틀림 → 80%로 통과
  test1.questions.forEach((q, i) => {
    const a = svc.startAttempt(uid, { verseId: q.verseId, mode: q.mode, purpose: 'promotion', testId: test1.testId });
    typingPause();
    svc.submitAttempt(uid, a.attemptId, i < 8 ? perfectAnswer(q.mode, a.verse.text) : []);
  });
  const before = svc.me(uid).points;
  const done = svc.finishPromotion(uid, test1.testId);
  assert.equal(done.passed, true);
  assert.equal(done.correct, 8);
  assert.equal(done.me.level, 2);
  assert.equal(done.me.points, before + 200);
  // 이제 2단계 구절이 열림
  assert.equal(svc.verses(uid).find((v) => v.id === '요1:12')!.status, 'new');
});

test('승급 시험 중 화면을 벗어나면 시험 전체 실패', () => {
  const { svc } = setup();
  const uid = svc.register('기드온').user.id;
  for (const v of VERSES.filter((x) => x.tier === 1)) certify(svc, uid, v.id, 'order');
  const t = svc.startPromotion(uid);
  const q = t.questions[0];
  const a = svc.startAttempt(uid, { verseId: q.verseId, mode: q.mode, purpose: 'promotion', testId: t.testId });
  svc.abortAttempt(uid, a.attemptId, 'left_screen');
  assert.throws(() => svc.finishPromotion(uid, t.testId), (e: ApiError) => e.status === 409);
  assert.equal(svc.me(uid).level, 1);
});

test('랭킹: 전체/주간 순위', () => {
  const { svc, clock } = setup();
  const a = svc.register('바울').user.id;
  const b = svc.register('베드로').user.id;
  certify(svc, a, '창1:1', 'order');
  certify(svc, a, '시23:1', 'order');
  certify(svc, b, '창1:1', 'order');

  const all = svc.leaderboard(b, 'all');
  assert.deepEqual(all.entries.map((e) => e.nickname), ['바울', '베드로']);
  assert.equal(all.me.rank, 2);

  clock.advance(8 * DAY);
  certify(svc, b, '시23:1', 'order');
  const week = svc.leaderboard(a, 'week');
  assert.deepEqual(week.entries.map((e) => e.nickname), ['베드로']);
  assert.equal(week.me.rank, null);
});

test('HTTP API: 가입 → 인증 → 랭킹', async () => {
  const { svc } = setup();
  const server = createApp(svc).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  try {
    const reg = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '마리아' }),
    });
    assert.equal(reg.status, 201);
    const { token } = await reg.json();
    const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    assert.equal((await fetch(`${base}/me`)).status, 401);
    const start = await (
      await fetch(`${base}/attempts`, {
        method: 'POST',
        headers: h,
        body: JSON.stringify({ verseId: '살전5:16', mode: 'order', purpose: 'certify' }),
      })
    ).json();
    const sub = await (
      await fetch(`${base}/attempts/${start.attemptId}/submit`, {
        method: 'POST',
        headers: h,
        body: JSON.stringify({ answer: ['항상', '기뻐하라'] }),
      })
    ).json();
    assert.equal(sub.passed, true);

    const lb = await (await fetch(`${base}/leaderboard?period=all`, { headers: h })).json();
    assert.equal(lb.entries[0].nickname, '마리아');

    const err = await fetch(`${base}/attempts`, { method: 'POST', headers: h, body: '{bad' });
    assert.equal(err.status, 400);
  } finally {
    server.close();
  }
});

test('HTTP API: 가입·로그인 요청 제한', async () => {
  const { svc } = setup();
  const server = createApp(svc, { authRateLimit: { max: 2, windowMs: 60000 } }).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  try {
    const post = (nickname: string) =>
      fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname }),
      });
    assert.equal((await post('하나')).status, 201);
    assert.equal((await post('두나')).status, 201);
    const third = await post('세나');
    assert.equal(third.status, 429);
    assert.ok(third.headers.get('retry-after'));
  } finally {
    server.close();
  }
});

test('웹 앱 함께 제공: 첫 화면·앱 안 경로는 index.html, API는 그대로', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'bm-web-'));
  writeFileSync(join(dir, 'index.html'), '<html>말씀암송</html>');
  writeFileSync(join(dir, 'app.js'), 'console.log(1)');
  const { svc } = setup();
  const server = createApp(svc, { webDir: dir }).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    for (const path of ['/', '/train', '/verse/%EB%A1%AC5%3A3-4']) {
      const r = await fetch(base + path);
      assert.equal(r.status, 200, path);
      assert.match(await r.text(), /말씀암송/);
    }
    assert.equal(await (await fetch(base + '/app.js')).text(), 'console.log(1)');
    assert.deepEqual(await (await fetch(base + '/api/health')).json(), { ok: true });
    const missing = await fetch(base + '/api/nope');
    assert.equal(missing.status, 404);
    assert.match((await missing.json()).error, /없는 주소/);
  } finally {
    server.close();
  }
});

test('구절 설명: 모든 구절에 배경·의미·묵상이 있고 API로 받을 수 있다', async () => {
  const { getExplanation } = await import('@bm/core/src/explanations');
  for (const v of VERSES) {
    const e = getExplanation(v.id);
    assert.ok(e, `${v.id} 설명 없음`);
    assert.ok(e.background.length > 15 && e.meaning.length > 40 && e.reflection.length > 20, `${v.id} 내용 부족`);
  }

  const { svc } = setup();
  const { token } = svc.register('바나바');
  const server = createApp(svc).listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ok = await fetch(`${base}/api/verses/${encodeURIComponent('요3:16')}/explanation`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.ref, '요한복음 3:16');
    assert.ok(body.notice);

    const missing = await fetch(`${base}/api/verses/nope/explanation`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(missing.status, 404);
    const noAuth = await fetch(`${base}/api/verses/${encodeURIComponent('요3:16')}/explanation`);
    assert.equal(noAuth.status, 401);
  } finally {
    server.close();
  }
});
