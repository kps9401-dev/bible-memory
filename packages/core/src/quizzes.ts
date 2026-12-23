import data from '../data/quizzes.json';
import type { QuizCategory, QuizDifficulty, QuizType } from './quiz';

/**
 * 성경퀴즈 문제은행.
 * 정답이 앱 묶음에 들어가지 않도록 index.ts에서 내보내지 않고 서버에서만 읽는다.
 * data/quizzes.json을 고치고 서버를 배포하면 앱에 바로 반영된다. id는 풀이 기록과 이어지므로 바꾸지 않는다.
 */
export interface Quiz {
  id: string;
  type: QuizType;
  difficulty: QuizDifficulty;
  category: QuizCategory;
  question: string;
  answer: string;
  wrong: string[];
  /** 근거 구절 (개역한글). verseId는 예: "창1:3-5" */
  verseId?: string;
  ref?: string;
  verseText?: string;
  /** 덧붙이는 설명 */
  note?: string;
}

export const QUIZZES: Quiz[] = data as Quiz[];

const byId = new Map(QUIZZES.map((q) => [q.id, q]));

export function getQuiz(id: string): Quiz | undefined {
  return byId.get(id);
}
