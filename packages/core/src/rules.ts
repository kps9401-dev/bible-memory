// 레벨, 포인트, 시간 제한, 복습 주기 규칙
import type { DrillMode } from './grading';
import { normalize, splitWords } from './grading';

/** 최고 레벨 */
export const MAX_LEVEL = 10;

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
  6: 150,
  7: 210,
  8: 270,
  9: 330,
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
  voice: '음성 암송',
};

/** 음성 암송은 전체 타이핑과 같은 난이도로 본다 (모든 단계에서 인증 가능) */
export const MODE_DIFFICULTY: Record<DrillMode, number> = { order: 0, initials: 1, full: 2, voice: 2 };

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
  if (level <= 6) return 1.0;
  if (level <= 8) return 0.9;
  return 0.8;
}

/** 시간 제한(초) */
export function timeLimitSec(mode: DrillMode, text: string, level: number): number {
  const words = splitWords(text).length;
  const chars = normalize(text).replace(/\s/g, '').length;
  let base: number;
  if (mode === 'order') base = 10 + 2.0 * words;
  else if (mode === 'initials') base = 15 + 1.8 * words;
  else if (mode === 'voice') base = 15 + 0.6 * chars; // 말하기 + 인식 대기 시간
  else base = 20 + 1.2 * chars;
  return Math.round(base * levelFactor(level));
}

export function reviewIntervalDays(stage: number): number {
  return REVIEW_INTERVALS_DAYS[Math.min(stage, REVIEW_INTERVALS_DAYS.length - 1)];
}

export function dailyBonus(streak: number): number {
  return POINTS.dailyBase * Math.min(Math.max(streak, 1), 5);
}

// ---------------- 2단계: 대결 ----------------

export const BATTLE = {
  /** 몇 라운드를 먼저 이기면 승리 */
  roundsToWin: 3,
  /** 최대 라운드 수 (5라운드 3선승) */
  maxRounds: 5,
  /** 라운드 사이 쉬는 시간(ms) */
  intermissionMs: 4000,
  /** 대결 출제 방식 */
  mode: 'initials' as DrillMode,
  /** 팀 대결 인원 (1 = 1:1) */
  teamSizes: [1, 2, 3] as const,
  /** Elo 레이팅 */
  initialRating: 1000,
  eloK: 32,
};

/** 대결에 거는 포인트: 참가자 중 가장 낮은 레벨 기준 */
export function battleStake(minLevel: number): number {
  if (minLevel >= 10) return 500;
  if (minLevel >= 9) return 400;
  if (minLevel >= 8) return 300;
  if (minLevel >= 7) return 200;
  if (minLevel >= 6) return 150;
  if (minLevel >= 5) return 100;
  if (minLevel >= 4) return 50;
  return 20;
}

/** Elo 기대 승률 */
export function eloExpected(rating: number, opponent: number): number {
  return 1 / (1 + Math.pow(10, (opponent - rating) / 400));
}

/** score: 승 1, 무 0.5, 패 0 */
export function eloNext(rating: number, opponent: number, score: number): number {
  return Math.round(rating + BATTLE.eloK * (score - eloExpected(rating, opponent)));
}

// ---------------- 2단계: 구독 ----------------

export const SUBSCRIPTION = {
  trialDays: 30,
  /** 무료 체험이 끝나고 구독하지 않으면 이 단계 구절까지만 인증 가능 */
  freeMaxTier: 2,
  plans: [
    { id: 'monthly', label: '월간 구독', priceKrw: 3900, days: 30 },
    { id: 'yearly', label: '연간 구독', priceKrw: 29000, days: 365 },
  ] as const,
};

export type PlanId = (typeof SUBSCRIPTION.plans)[number]['id'];

// ---------------- 2단계: 커닝 방지 ----------------

/**
 * 사람이 낼 수 없는 입력 속도. 이보다 빠르면 붙여넣기·자동 입력으로 보고 실패 처리한다.
 * 전체 타이핑: 글자당 최소 0.12초, 첫 글자: 어절당 최소 0.15초
 */
export const MIN_INPUT_SEC = { full: 0.12, initials: 0.15, voice: 0.08 } as const;

export function tooFast(mode: DrillMode, text: string, elapsedMs: number): boolean {
  if (mode === 'order') return false;
  const units =
    mode === 'initials' ? splitWords(text).length : normalize(text).replace(/\s/g, '').length;
  return elapsedMs < units * MIN_INPUT_SEC[mode] * 1000;
}
