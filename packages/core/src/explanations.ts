import data from '../data/explanations.json';
import { getVerse } from './verses';

/**
 * 구절 설명 (미리 써 둔 해설).
 * 앱 묶음에 넣지 않고 서버에서만 읽도록 index.ts에서 내보내지 않는다.
 * 내용을 고치면 서버 배포만으로 앱에 바로 반영된다.
 */
export interface Explanation {
  verseId: string;
  ref: string;
  /** 배경: 누가, 언제, 어떤 상황에서 한 말인지 */
  background: string;
  /** 의미: 핵심 단어와 뜻 풀이 */
  meaning: string;
  /** 묵상: 오늘 내 삶에 적용할 점 */
  reflection: string;
  /** 해설 출처·주의 문구 */
  notice: string;
}

type Raw = { background: string; meaning: string; reflection: string };
const EXPLANATIONS = data as Record<string, Raw>;

export const EXPLANATION_NOTICE =
  '이 해설은 여러 교단이 함께 받아들이는 일반적인 성경 이해를 바탕으로 쓴 묵상 도우미예요. 더 깊은 이해는 출석하는 교회의 목회자와 함께 나눠 보세요.';

export function getExplanation(verseId: string): Explanation | undefined {
  const v = getVerse(verseId);
  const e = EXPLANATIONS[verseId];
  if (!v || !e) return undefined;
  return { verseId, ref: v.ref, ...e, notice: EXPLANATION_NOTICE };
}

export function explanationIds(): string[] {
  return Object.keys(EXPLANATIONS);
}
