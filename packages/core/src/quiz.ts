// 성경퀴즈 규칙: 난이도별 제한 시간, 점수, 레벨, 대결 (서버와 앱이 함께 사용)
// 문제와 정답은 quizzes.ts에 있고, 앱 묶음에 들어가지 않는다.

export type QuizType = 'choice' | 'ox';
export type QuizDifficulty = 1 | 2 | 3 | 4;
export type QuizCategory = 'history' | 'people' | 'jesus' | 'church' | 'word' | 'basics';
export type QuizKind = 'daily' | 'level' | 'category' | 'review';

export const QUIZ_CATEGORIES: { id: QuizCategory; label: string; icon: string }[] = [
  { id: 'history', label: '구약 역사', icon: '🏛️' },
  { id: 'people', label: '구약 인물', icon: '🧔' },
  { id: 'jesus', label: '예수님의 생애', icon: '✝️' },
  { id: 'church', label: '초대교회·서신', icon: '⛵' },
  { id: 'word', label: '말씀 맞히기', icon: '📜' },
  { id: 'basics', label: '성경 상식', icon: '💡' },
];

/** 난이도별 기본 제한 시간과 점수. 어려울수록 시간도 점수도 많다. */
export const QUIZ_DIFFICULTY: Record<QuizDifficulty, { label: string; seconds: number; points: number }> = {
  1: { label: '쉬움', seconds: 10, points: 10 },
  2: { label: '보통', seconds: 15, points: 20 },
  3: { label: '어려움', seconds: 20, points: 30 },
  4: { label: '고난도', seconds: 30, points: 40 },
};

/** 제한 시간(초): 난이도 기본 시간 + 긴 문제는 읽을 시간(30자를 넘는 10자마다 1초) */
export function quizTimeLimitSec(difficulty: QuizDifficulty, question: string): number {
  const extra = Math.max(0, Math.ceil((Array.from(question).length - 30) / 10));
  return QUIZ_DIFFICULTY[difficulty].seconds + extra;
}

export const QUIZ = {
  /** 한 판의 문제 수 */
  questions: 10,
  /** 처음 보고 바로 맞히면 남은 시간에 비례해 최대 50% 추가 */
  speedBonus: 0.5,
  /** 전에 틀렸던 문제를 처음 맞히면 기본 점수의 절반 */
  retryRatio: 0.5,
  /** 이미 맞힌 문제를 다시 맞히면 받는 점수 (하루 한 번) */
  repeatPoints: 2,
  /** 오늘의 퀴즈: 끝까지 풀면 / 모두 맞히면 추가 점수 */
  dailyComplete: 20,
  dailyPerfect: 30,
};

/** 레벨별 이름과 필요한 누적 퀴즈 점수 */
export const QUIZ_LEVELS = [
  { level: 1, title: '새싹', score: 0 },
  { level: 2, title: '말씀 탐험가', score: 150 },
  { level: 3, title: '성경 이야기꾼', score: 500 },
  { level: 4, title: '두루마리 수집가', score: 1000 },
  { level: 5, title: '말씀 길잡이', score: 1800 },
  { level: 6, title: '지혜의 사람', score: 2800 },
  { level: 7, title: '말씀 파수꾼', score: 4000 },
  { level: 8, title: '성경 박사', score: 5500 },
  { level: 9, title: '퀴즈 고수', score: 7500 },
  { level: 10, title: '퀴즈 달인', score: 10000 },
];

export function quizLevel(score: number) {
  let current = QUIZ_LEVELS[0];
  for (const l of QUIZ_LEVELS) if (score >= l.score) current = l;
  return current;
}

/** 레벨에 맞춘 한 판(10문제)의 난이도 구성 */
export function quizMix(level: number): Record<QuizDifficulty, number> {
  if (level <= 2) return { 1: 7, 2: 3, 3: 0, 4: 0 };
  if (level <= 4) return { 1: 3, 2: 5, 3: 2, 4: 0 };
  if (level <= 6) return { 1: 1, 2: 4, 3: 4, 4: 1 };
  if (level <= 8) return { 1: 0, 2: 3, 3: 4, 4: 3 };
  return { 1: 0, 2: 1, 3: 4, 4: 5 };
}

/** 오늘의 퀴즈는 모두가 같은 문제를 풀므로 난이도를 고르게 섞는다 */
export const QUIZ_DAILY_MIX: Record<QuizDifficulty, number> = { 1: 3, 2: 3, 3: 3, 4: 1 };

export const QUIZ_BATTLE = {
  /** 7문제 4선승 */
  roundsToWin: 4,
  maxRounds: 7,
  intermissionMs: 4000,
  /** 판돈은 없고, 결과에 따라 퀴즈 점수를 얻는다 */
  points: { win: 30, draw: 10, lose: 5 },
  /** 하루에 점수를 받을 수 있는 대결 수 (짜고 점수 올리기 방지) */
  rewardedPerDay: 10,
};
