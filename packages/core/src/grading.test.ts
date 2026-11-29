import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gradeFull,
  gradeInitials,
  gradeOrder,
  initialsOf,
  initialsProgress,
  splitWords,
} from './grading';
import { certifyModeForTier, modeAllowedForCertify, timeLimitSec } from './rules';
import { VERSES, getVerse } from './verses';

const JOHN316 = getVerse('요3:16')!.text;

test('구절 데이터: 100구절, 단계별 10/15/20/25/30', () => {
  assert.equal(VERSES.length, 100);
  const counts = [1, 2, 3, 4, 5].map((t) => VERSES.filter((v) => v.tier === t).length);
  assert.deepEqual(counts, [10, 15, 20, 25, 30]);
  assert.equal(new Set(VERSES.map((v) => v.id)).size, 100);
});

test('어절 분리와 첫 글자', () => {
  assert.deepEqual(splitWords('범사에 감사하라, 이는!'), ['범사에', '감사하라', '이는']);
  assert.deepEqual(initialsOf('태초에 하나님이 천지를 창조하시니라'), ['태', '하', '천', '창']);
});

test('첫 글자 모드: 음절과 초성 모두 인정, 띄어쓰기 무시', () => {
  assert.equal(gradeInitials('태초에 하나님이 천지를 창조하시니라', '태하천창').accuracy, 1);
  assert.equal(gradeInitials('태초에 하나님이 천지를 창조하시니라', 'ㅌ ㅎ ㅊ ㅊ').accuracy, 1);
  assert.equal(gradeInitials('태초에 하나님이 천지를 창조하시니라', '태하천').accuracy, 0.75);
  assert.equal(gradeInitials('태초에 하나님이 천지를 창조하시니라', '태하천').passed, false);
});

test('전체 타이핑: 문장부호·띄어쓰기 무시, 오타 1개 허용', () => {
  const ok = gradeFull(JOHN316, JOHN316.replace(/ /g, ''));
  assert.equal(ok.accuracy, 1);
  const typo = gradeFull(JOHN316, JOHN316.replace('독생자', '독생지'));
  assert.ok(typo.accuracy > 0.95 && typo.passed);
  assert.equal(gradeFull(JOHN316, '하나님이 세상을').passed, false);
});

test('순서 맞추기: 틀린 탭은 오답으로 셈', () => {
  const text = '항상 기뻐하라';
  assert.deepEqual(gradeOrder(text, ['항상', '기뻐하라']), { accuracy: 1, passed: true, completed: true, errors: 0 });
  const r = gradeOrder(text, ['기뻐하라', '항상', '기뻐하라']);
  assert.equal(r.errors, 1);
  assert.equal(r.accuracy, 0.667);
  assert.equal(gradeOrder(text, ['항상']).completed, false);
  assert.equal(gradeOrder(text, ['항상']).accuracy, 0);
});

test('첫 글자 실시간 진행: 한글 조합 중 글자는 오답 아님', () => {
  const text = '하나님이 세상을 이처럼';
  assert.deepEqual(initialsProgress(text, '하'), { revealed: 1, wrong: false });
  // "하" 다음 "ㅅ"을 치면 입력기가 잠깐 "핫"으로 보여준다
  assert.deepEqual(initialsProgress(text, '핫'), { revealed: 0, wrong: false });
  assert.deepEqual(initialsProgress(text, '하세'), { revealed: 2, wrong: false });
  assert.deepEqual(initialsProgress(text, '하가'), { revealed: 1, wrong: true });
  assert.deepEqual(initialsProgress(text, '하가세'), { revealed: 1, wrong: true });
});

test('인증 모드와 시간 제한', () => {
  assert.equal(certifyModeForTier(1), 'order');
  assert.equal(certifyModeForTier(3), 'initials');
  assert.equal(certifyModeForTier(5), 'full');
  assert.equal(modeAllowedForCertify('full', 1), true);
  assert.equal(modeAllowedForCertify('order', 2), false);
  assert.ok(timeLimitSec('full', JOHN316, 5) < timeLimitSec('full', JOHN316, 1));
});

test('2단계 규칙: 판돈, Elo, 입력 속도', async () => {
  const { battleStake, eloNext, tooFast } = await import('./rules');
  assert.deepEqual([3, 4, 5].map(battleStake), [20, 50, 100]);
  assert.equal(eloNext(1000, 1000, 1), 1016);
  assert.equal(eloNext(1000, 1000, 0), 984);
  assert.equal(tooFast('full', JOHN316, 1000), true);
  assert.equal(tooFast('full', JOHN316, 30000), false);
  assert.equal(tooFast('order', JOHN316, 1), false);
});
