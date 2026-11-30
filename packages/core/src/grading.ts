// 암송 채점 로직. 서버(최종 판정)와 앱(실시간 피드백)이 함께 사용한다.
import { chosungOf, decompose, toJamo } from './hangul';

export type DrillMode = 'order' | 'initials' | 'full' | 'voice';

export interface GradeResult {
  /** 0~1 정확도 */
  accuracy: number;
  passed: boolean;
}

/** 모드별 통과 기준 정확도 */
export const PASS_THRESHOLD: Record<DrillMode, number> = {
  order: 0.8,
  initials: 0.9,
  full: 0.95,
  // 음성 인식은 맞춤법·띄어쓰기·옛말 표기 오차가 있어 자모 단위로 너그럽게 본다
  voice: 0.85,
};

/** 문장부호를 지우고 공백을 하나로 정리한다. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 구절을 어절(띄어쓰기 단위) 배열로 나눈다. */
export function splitWords(text: string): string[] {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

/** 첫 글자 모드의 정답: 각 어절의 첫 글자 */
export function initialsOf(text: string): string[] {
  return splitWords(text).map((w) => Array.from(w)[0]);
}

/** 편집 거리(레벤슈타인). eq 로 글자 비교 방식을 바꿀 수 있다. */
export function editDistance<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = (x, y) => x === y): number {
  const prev = new Array(b.length + 1);
  const cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = eq(a[i - 1], b[j - 1]) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

function toAccuracy(distance: number, targetLength: number): number {
  if (targetLength === 0) return 1;
  return Math.max(0, 1 - distance / targetLength);
}

function result(accuracy: number, mode: DrillMode): GradeResult {
  const rounded = Math.round(accuracy * 1000) / 1000;
  return { accuracy: rounded, passed: rounded >= PASS_THRESHOLD[mode] };
}

/** 입력한 글자가 해당 어절의 첫 글자와 맞는지. 음절("하") 또는 초성("ㅎ") 모두 인정. */
export function initialMatches(typed: string, target: string): boolean {
  return typed === target || typed === chosungOf(target);
}

function inputChars(input: string): string[] {
  return Array.from(normalize(input).replace(/\s/g, ''));
}

/** 첫 글자 모드 채점 */
export function gradeInitials(text: string, input: string): GradeResult {
  const target = initialsOf(text);
  const typed = inputChars(input);
  const dist = editDistance(typed, target, (t, g) => initialMatches(t, g));
  return result(toAccuracy(dist, target.length), 'initials');
}

/** 전체 타이핑 모드 채점 (띄어쓰기·문장부호 무시) */
export function gradeFull(text: string, input: string): GradeResult {
  const target = Array.from(normalize(text).replace(/\s/g, ''));
  const typed = inputChars(input);
  return result(toAccuracy(editDistance(typed, target), target.length), 'full');
}

/**
 * 순서 맞추기 모드 채점. taps 는 사용자가 누른 어절을 순서대로 담은 배열(틀린 탭 포함).
 * 다음에 와야 할 어절과 같으면 진행, 다르면 오답으로 센다.
 */
export function gradeOrder(text: string, taps: string[]): GradeResult & { completed: boolean; errors: number } {
  const words = splitWords(text);
  let p = 0;
  let errors = 0;
  for (const tap of taps) {
    if (p >= words.length) break;
    if (tap === words[p]) p++;
    else errors++;
  }
  const completed = p === words.length;
  const accuracy = completed ? words.length / (words.length + errors) : 0;
  return { ...result(accuracy, 'order'), completed, errors };
}

/**
 * 음성 암송 채점: 음성 인식 결과를 자모(초성·중성·종성) 단위로 비교한다.
 * "볼찌어다" ↔ "볼지어다"처럼 소리는 같고 표기만 다른 경우를 작은 차이로 본다.
 */
export function gradeVoice(text: string, transcript: string): GradeResult {
  const jamo = (s: string) => Array.from(normalize(s).replace(/\s/g, '')).flatMap(toJamo);
  const target = jamo(text);
  return result(toAccuracy(editDistance(jamo(transcript), target), target.length), 'voice');
}

export function grade(mode: DrillMode, text: string, answer: string | string[]): GradeResult {
  if (mode === 'order') {
    const { accuracy, passed } = gradeOrder(text, Array.isArray(answer) ? answer : []);
    return { accuracy, passed };
  }
  const input = Array.isArray(answer) ? answer.join(' ') : answer;
  if (mode === 'voice') return gradeVoice(text, input);
  return mode === 'initials' ? gradeInitials(text, input) : gradeFull(text, input);
}

export interface InitialsProgress {
  /** 맞게 입력해서 공개된 어절 수 */
  revealed: number;
  /** 공개된 어절 다음 글자가 틀렸는지 */
  wrong: boolean;
}

/**
 * 첫 글자 모드의 실시간 진행 상황.
 * 한글 입력기는 조합 중에 "핫"(→"하세")처럼 잠깐 다른 글자를 보여주므로,
 * 마지막 글자가 정답 글자와 초성·중성이 같으면 아직 입력 중으로 보고 오답 처리하지 않는다.
 */
export function initialsProgress(text: string, input: string): InitialsProgress {
  const target = initialsOf(text);
  const typed = inputChars(input);
  let i = 0;
  while (i < typed.length && i < target.length && initialMatches(typed[i], target[i])) i++;
  if (i >= typed.length) return { revealed: i, wrong: false };
  if (i === typed.length - 1 && i < target.length && isComposing(typed[i], target[i])) {
    return { revealed: i, wrong: false };
  }
  return { revealed: i, wrong: true };
}

function isComposing(typed: string, target: string): boolean {
  const a = decompose(typed);
  const b = decompose(target);
  return !!a && !!b && a.cho === b.cho && a.jung === b.jung;
}
