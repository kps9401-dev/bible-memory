// 한글 음절 분해 유틸리티 (초성/중성/종성)

const SYLLABLE_START = 0xac00;
const SYLLABLE_END = 0xd7a3;

export const CHOSUNG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

export function isSyllable(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return c >= SYLLABLE_START && c <= SYLLABLE_END;
}

export interface Decomposed {
  cho: number;
  jung: number;
  jong: number; // 0 = 받침 없음
}

export function decompose(ch: string): Decomposed | null {
  if (!isSyllable(ch)) return null;
  const offset = (ch.codePointAt(0) as number) - SYLLABLE_START;
  return {
    cho: Math.floor(offset / 588),
    jung: Math.floor((offset % 588) / 28),
    jong: offset % 28,
  };
}

/**
 * 글자를 자모 단위로 쪼갠다. "한" → ["c18", "j0", "t4"] (초성·중성·종성 번호)
 * 한글 음절이 아니면 글자 그대로 하나만 돌려준다.
 */
export function toJamo(ch: string): string[] {
  const d = decompose(ch);
  if (!d) return [ch];
  const out = [`c${d.cho}`, `j${d.jung}`];
  if (d.jong) out.push(`t${d.jong}`);
  return out;
}

/** 음절의 초성 자모(호환 자모)를 돌려준다. 한글 음절이 아니면 null. */
export function chosungOf(ch: string): string | null {
  const d = decompose(ch);
  return d ? CHOSUNG[d.cho] : null;
}
