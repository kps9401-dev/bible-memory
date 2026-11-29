// 레벨, 포인트, 시간 제한, 복습 주기 규칙
import type { DrillMode } from './grading';
import { normalize, splitWords } from './grading';

/** 1단계(MVP)에서 열려 있는 최고 레벨 */
export const MAX_LEVEL = 5;

/** 게임 모드가 열리는 레벨 (2단계에서 구현) */
export const GAME_UNLOCK_LEVEL = 3;

/**
 * 다음 레벨로 승급 시험을 보기 위해 필요한 누적 암송 구절 수.
 * key = 현재 레벨. 예) Lv.1 → Lv.2 승급에는 10구절 필요.
 */
export const PROMOTION_REQUIREMENT: Record<number, number> = {
  1: 10,
  2: 25,
  3: 45,
  4: 70,
  5: 100,
};

/** 승급 시험 문항 수와 통과 기준 */
export const PROMOTION_QUESTIONS = 10;
export const PROMOTION_PASS_RATIO = 0.8;

export const POINTS = {
  certify: 10, // 구절 암송 인증 성공
  review: 3, // 복습 성공
  promotion: 200, // 승급
  dailyBase: 5, // 하루 첫 성공 시 연속 출석 보너스 = dailyBase × min(연속일, 5)
};

/** 복습 간격(일). stage 0 → 1일 뒤, stage 1 → 3일 뒤 ... */
export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30, 60];

export const MODE_LABEL: Record<DrillMode, string> = {
  order: '순서 맞추기',
  initials: '첫 글자 입력',
  full: '전체 타이핑',
};

const MODE_DIFFICULTY: Record<DrillMode, number> = { order: 0, initials: 1, full: 2 };

/** 구절 단계(tier)별 암송 인증 최소 모드 */
export function certifyModeForTier(tier: number): DrillMode {
  if (tier <= 1) return 'order';
  if (tier <= 4) return 'initials';
  return 'full';
}

/** 선택한 모드가 인증에 쓸 수 있을 만큼 어려운지 */
export function modeAllowedForCertify(mode: DrillMode, tier: number): boolean {
  return MODE_DIFFICULTY[mode] >= MODE_DIFFICULTY[certifyModeForTier(tier)];
}

/** 사용자의 레벨에서 그 구절을 인증할 수 있는지 */
export function verseUnlocked(tier: number, userLevel: number): boolean {
  return tier <= userLevel;
}

/** 레벨이 높을수록 시간 제한이 빡빡해진다 */
function levelFactor(level: number): number {
  if (level <= 2) return 1.5;
  if (level === 3) return 1.2;
  return 1.0;
}

/** 시간 제한(초) */
export function timeLimitSec(mode: DrillMode, text: string, level: number): number {
  const words = splitWords(text).length;
  const chars = normalize(text).replace(/\s/g, '').length;
  let base: number;
  if (mode === 'order') base = 10 + 2.0 * words;
  else if (mode === 'initials') base = 15 + 1.8 * words;
  else base = 20 + 1.2 * chars;
  return Math.round(base * levelFactor(level));
}

export function reviewIntervalDays(stage: number): number {
  return REVIEW_INTERVALS_DAYS[Math.min(stage, REVIEW_INTERVALS_DAYS.length - 1)];
}

export function dailyBonus(streak: number): number {
  return POINTS.dailyBase * Math.min(Math.max(streak, 1), 5);
}
