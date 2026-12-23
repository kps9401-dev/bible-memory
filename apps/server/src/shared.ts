// 서버 여러 곳에서 함께 쓰는 작은 것들

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type Team = 'A' | 'B';

/** 한국 시간 기준 날짜 문자열 (연속 출석·오늘의 퀴즈 계산용) */
export function kstDate(ms: number): string {
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
