import data from '../data/verses.json';

export interface Verse {
  id: string; // 예: "요3:16"
  tier: number; // 1~10, 해당 레벨부터 인증 가능
  topic: string;
  book: string;
  chapter: number;
  verse: number;
  /** 연속 구절의 끝 절 (예: 롬 5:3-4 → 4) */
  verseEnd?: number;
  ref: string; // 예: "요한복음 3:16"
  text: string;
}

export const VERSES: Verse[] = data as Verse[];

const byId = new Map(VERSES.map((v) => [v.id, v]));

export function getVerse(id: string): Verse | undefined {
  return byId.get(id);
}

/** 본문 출처 표시 (성명표시권 준수) */
export const BIBLE_ATTRIBUTION = '성경 본문: 개역한글판 (대한성서공회, 1961)';
