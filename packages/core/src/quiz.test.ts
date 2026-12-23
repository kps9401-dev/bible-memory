import test from 'node:test';
import assert from 'node:assert/strict';
import { QUIZ, QUIZ_CATEGORIES, QUIZ_DIFFICULTY, QUIZ_LEVELS, quizLevel, quizMix, quizTimeLimitSec } from './quiz';
import { QUIZZES } from './quizzes';
import { getVerse } from './verses';

test('퀴즈 문제은행: 형식이 올바르고 중복이 없다', () => {
  assert.ok(QUIZZES.length >= 400);
  assert.equal(new Set(QUIZZES.map((q) => q.id)).size, QUIZZES.length);
  assert.equal(new Set(QUIZZES.map((q) => q.question)).size, QUIZZES.length);
  const categories = new Set(QUIZ_CATEGORIES.map((c) => c.id));
  for (const q of QUIZZES) {
    assert.ok(categories.has(q.category), q.id);
    assert.ok(QUIZ_DIFFICULTY[q.difficulty], q.id);
    const choices = [q.answer, ...q.wrong];
    assert.equal(choices.length, q.type === 'ox' ? 2 : 4, q.id);
    assert.equal(new Set(choices).size, choices.length, q.id);
    if (q.type === 'ox') assert.deepEqual([...choices].sort(), ['O', 'X'], q.id);
    // 근거: 구절이 있거나(본문 포함) 설명이 있어야 한다. OX의 X는 왜 틀렸는지 설명한다.
    assert.equal(!!q.verseId, !!q.verseText, q.id);
    if (q.type === 'ox' && q.answer === 'X') assert.ok(q.note, q.id);
    const v = q.verseId && getVerse(q.verseId);
    if (v) assert.equal(q.verseText, v.text, q.id);
  }
});

test('말씀 빈칸·인용 문제: 정답을 넣은 인용이 근거 구절에 그대로 있다', () => {
  const squash = (s: string) => s.replace(/[^가-힣]/g, '').replaceAll('찌', '지');
  for (const q of QUIZZES.filter((x) => x.category === 'word' && x.type === 'choice' && x.verseText)) {
    const quotes = [...q.question.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]);
    const quoted = quotes.find((s) => s.includes('( )')) ?? quotes[0];
    for (const part of quoted?.split('…') ?? []) {
      assert.ok(squash(q.verseText!).includes(squash(part.replace('( )', q.answer))), `${q.id}: ${part}`);
    }
  }
});

test('퀴즈 제한 시간: 어려울수록 길고, 긴 문제는 조금 더 준다', () => {
  const t = ([1, 2, 3, 4] as const).map((d) => quizTimeLimitSec(d, '짧은 문제'));
  assert.deepEqual(t, [10, 15, 20, 30]);
  assert.equal(quizTimeLimitSec(1, '가'.repeat(50)), 12);
});

test('퀴즈 레벨: 점수 경계와 난이도 구성', () => {
  assert.equal(quizLevel(0).level, 1);
  assert.equal(quizLevel(149).level, 1);
  assert.equal(quizLevel(150).level, 2);
  assert.equal(quizLevel(999999).level, 10);
  for (const l of QUIZ_LEVELS) {
    assert.equal(Object.values(quizMix(l.level)).reduce((a, b) => a + b, 0), QUIZ.questions);
  }
});
