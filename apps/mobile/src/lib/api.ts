import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { DrillMode, QuizCategory, QuizDifficulty, QuizKind, QuizType } from '@bm/core';
import { RELEASE_BUILD } from './release';

/**
 * 서버 주소
 * - 웹: 서버가 웹 앱을 함께 제공하므로 지금 연 주소 그대로 (예: https://malsseum-amsong.fly.dev, http://192.168.0.5:4000)
 *       단, Expo 개발 서버(8081)로 열었으면 같은 호스트의 4000번
 * - 앱: EXPO_PUBLIC_API_URL > Expo 개발 서버 호스트의 4000번
 */
function resolveBaseUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const { protocol, hostname, port, origin } = window.location;
    return port === '8081' ? `${protocol}//${hostname}:4000` : origin;
  }
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:4000`;
}

/** 빌드에 들어간 기본 서버 주소 */
export const DEFAULT_API_URL = resolveBaseUrl();
const API_URL_KEY = 'bm.apiUrl';
let apiUrl = DEFAULT_API_URL;

/** 지금 쓰는 서버 주소 (테스트 중에는 앱에서 바꿀 수 있음) */
export function getApiUrl() {
  return apiUrl;
}

export function getWsUrl() {
  return apiUrl.replace(/^http/, 'ws') + '/ws';
}

/** 저장해 둔 서버 주소를 불러온다 (앱 시작 시 한 번) */
export async function loadApiUrl(): Promise<string> {
  // 공개 빌드에는 주소를 되돌릴 화면이 없으므로, 예전에 저장한 테스트 주소는 쓰지 않는다
  if (RELEASE_BUILD) return apiUrl;
  try {
    const saved = await AsyncStorage.getItem(API_URL_KEY);
    if (saved) apiUrl = saved;
  } catch {
    // 저장소를 못 쓰면 기본값
  }
  return apiUrl;
}

/**
 * 사용자가 입력한 주소를 정리한다.
 * "192.168.0.5" → "http://192.168.0.5:4000", "https://abc.fly.dev/" → "https://abc.fly.dev"
 */
export function normalizeServerUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '');
  if (!url) return url;
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  const m = url.match(/^(https?):\/\/([^/:]+)(:\d+)?$/i);
  // 내부망 IP·localhost에 포트가 없으면 서버 기본 포트 4000을 붙인다
  if (m && !m[3] && /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(m[2])) url = `${m[1]}://${m[2]}:4000`;
  return url;
}

/** 서버가 응답하는지 확인 (5초 안에) */
export async function checkServer(url: string): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`${url}/api/health`, { signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error();
  } catch {
    throw new ApiError(0, `서버(${url})에 연결할 수 없어요. 주소와 와이파이를 확인해 주세요.`);
  } finally {
    clearTimeout(timer);
  }
}

/** 서버 주소를 바꾼다. null이면 기본값으로 */
export async function setApiUrl(url: string | null) {
  apiUrl = url ?? DEFAULT_API_URL;
  try {
    if (url) await AsyncStorage.setItem(API_URL_KEY, url);
    else await AsyncStorage.removeItem(API_URL_KEY);
  } catch {
    // 이번 실행 동안만 유지
  }
}

export function getToken() {
  return token;
}
const TOKEN_KEY = 'bm.token';

let token: string | null = null;

export async function loadToken(): Promise<string | null> {
  try {
    token = await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    token = null;
  }
  return token;
}

export async function saveToken(value: string | null) {
  token = value;
  try {
    if (value) await AsyncStorage.setItem(TOKEN_KEY, value);
    else await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // 저장소를 쓸 수 없으면 이번 실행 동안만 유지
  }
}

/**
 * 저장된 로그인이 서버에서 해지됐을 때(다른 기기에서 새로 로그인 등) 부를 함수.
 * auth.tsx가 등록해서, 어느 화면에 있든 바로 로그아웃시키고 안내를 띄운다.
 */
let onSessionRevoked: ((message: string) => void) | null = null;
export function setSessionRevokedHandler(handler: ((message: string) => void) | null) {
  onSessionRevoked = handler;
}
export const SESSION_REVOKED_MESSAGE = '다른 기기에서 로그인되어 이 기기는 로그아웃되었어요. 다시 로그인해 주세요.';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  const sentToken = token;
  try {
    res = await fetch(`${apiUrl}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, '서버에 연결할 수 없습니다. 네트워크를 확인해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && sentToken && sentToken === token) {
    onSessionRevoked?.(data.error ?? SESSION_REVOKED_MESSAGE);
  }
  if (!res.ok) throw new ApiError(res.status, data.error ?? '요청을 처리하지 못했습니다.');
  return data as T;
}

// ---------- 타입 ----------

export type Purpose = 'practice' | 'certify' | 'review' | 'promotion';
export type VerseStatus = 'locked' | 'new' | 'due' | 'memorized';

export interface Me {
  id: number;
  nickname: string;
  level: number;
  points: number;
  streak: number;
  memorized: number;
  totalVerses: number;
  dueReviews: number;
  nextLevel: { level: number; required: number; canPromote: boolean } | null;
  maxLevel: number;
  gameUnlocked: boolean;
  rank: number;
  rating: number;
  battleStake: number;
  email: string | null;
  hasPassword: boolean;
  googleLinked: boolean;
  subscription: Subscription;
}

export interface Session {
  token: string;
  user: Me;
}

/** 서버에 켜져 있는 로그인 기능 */
export interface AuthOptions {
  google: boolean;
  passwordReset: boolean;
}

/** Google 로그인 결과: 계정이 있으면 로그인, 없으면 닉네임을 정해 가입 */
export type GoogleFinish =
  | ({ status: 'login' } & Session)
  | { status: 'signup'; ticket: string; email: string | null };

export interface Subscription {
  /** free = 결제 연결 전 전체 무료 개방 (구독 화면을 숨긴다) */
  status: 'free' | 'trial' | 'active' | 'expired';
  active: boolean;
  trialEndsAt: number;
  trialDaysLeft: number;
  until: number | null;
  plan: string | null;
}

/** 구절 설명 (서버에 미리 써 둔 해설) */
export interface Explanation {
  verseId: string;
  ref: string;
  background: string;
  meaning: string;
  reflection: string;
  notice: string;
}

export interface Plan {
  id: 'monthly' | 'yearly';
  label: string;
  priceKrw: number;
  days: number;
}

export interface BattleRecord {
  id: number;
  teamSize: number;
  stake: number;
  winner: 'A' | 'B' | null;
  scoreA: number;
  scoreB: number;
  startedAt: number;
  endReason: string;
  team: 'A' | 'B';
  pointsDelta: number;
  ratingAfter: number;
}

export interface VerseItem {
  id: string;
  tier: number;
  topic: string;
  ref: string;
  text: string;
  verse: number;
  verseEnd?: number;
  certifyMode: DrillMode;
  status: VerseStatus;
  stage: number;
  dueAt: number | null;
  bestAccuracy: number;
  attempts: number;
}

export interface AttemptStart {
  attemptId: number;
  verse: { id: string; ref: string; text: string; tier: number };
  mode: DrillMode;
  purpose: Purpose;
  timeLimitSec: number | null;
  deadlineAt: number | null;
  serverNow: number;
}

export interface Award {
  reason: string;
  amount: number;
}

export interface AttemptResult {
  accuracy: number;
  passed: boolean;
  result: 'passed' | 'failed' | 'timeout' | 'suspicious';
  awards: Award[];
  pointsAwarded: number;
  correctText: string;
  me: Me;
}

export interface PromotionStart {
  testId: number;
  fromLevel: number;
  toLevel: number;
  passRatio: number;
  questions: { verseId: string; ref: string; mode: DrillMode }[];
}

export interface PromotionResult {
  passed: boolean;
  correct: number;
  total: number;
  needed: number;
  awards: Award[];
  me: Me;
}

export interface LeaderboardEntry {
  rank: number | null;
  id: number;
  nickname: string;
  level: number;
  points: number;
}

export interface Leaderboard {
  period: 'all' | 'week';
  entries: LeaderboardEntry[];
  me: LeaderboardEntry;
}

// ---------- 성경퀴즈 ----------

export interface QuizLevelInfo {
  level: number;
  title: string;
  levelScore: number;
  next: { level: number; title: string; score: number } | null;
}

export interface QuizSummary extends QuizLevelInfo {
  score: number;
  rank: number | null;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  answered: number;
  correct: number;
  solved: number;
  total: number;
  wrongNotes: number;
  daily: { status: 'new' | 'playing' | 'done'; correct: number; score: number; total: number };
  /** 최근 7일 1위 */
  king: { id: number; nickname: string; score: number } | null;
  categories: { id: QuizCategory; label: string; icon: string; total: number; solved: number }[];
}

export interface QuizQuestion {
  n: number;
  total: number;
  type: QuizType;
  difficulty: QuizDifficulty;
  category: QuizCategory;
  question: string;
  choices: string[];
  timeLimitSec: number;
  deadlineAt: number;
  serverNow: number;
}

/** 답한 뒤에 받는 정답과 근거 구절 */
export interface QuizReveal {
  answer: string;
  ref: string | null;
  text: string | null;
  note: string | null;
  memorizeId: string | null;
}

export interface QuizResult {
  kind: QuizKind;
  total: number;
  correct: number;
  score: number;
  bonus: number;
  me: QuizSummary;
}

export type QuizNext =
  | { done: false; question: QuizQuestion; correct: number; score: number }
  | { done: true; result: QuizResult };

export interface QuizAnswer extends QuizReveal {
  outcome: 'correct' | 'wrong' | 'timeout' | 'left_screen';
  points: number;
  answerIndex: number;
  levelUp: QuizLevelInfo | null;
  result: QuizResult | null;
}

export type QuizPeriod = 'week' | 'all' | 'battle';

export interface QuizLeaderboardEntry {
  rank: number | null;
  id: number;
  nickname: string;
  level: number;
  score: number;
}

export interface QuizLeaderboard {
  period: QuizPeriod;
  entries: QuizLeaderboardEntry[];
  me: QuizLeaderboardEntry;
}

// ---------- 호출 ----------

export const api = {
  register: (nickname: string) => request<Session>('POST', '/auth/register', { nickname }),
  me: () => request<Me>('GET', '/me'),
  verses: () => request<VerseItem[]>('GET', '/verses'),
  explanation: (verseId: string) =>
    request<Explanation>('GET', `/verses/${encodeURIComponent(verseId)}/explanation`),
  startAttempt: (verseId: string, mode: DrillMode, purpose: Purpose, testId?: number) =>
    request<AttemptStart>('POST', '/attempts', { verseId, mode, purpose, testId }),
  submit: (attemptId: number, answer: string | string[]) =>
    request<AttemptResult>('POST', `/attempts/${attemptId}/submit`, { answer }),
  abort: (attemptId: number, reason: 'left_screen' | 'gave_up') =>
    request<{ result: string }>('POST', `/attempts/${attemptId}/abort`, { reason }),
  startPromotion: () => request<PromotionStart>('POST', '/promotion/start'),
  finishPromotion: (testId: number) => request<PromotionResult>('POST', `/promotion/${testId}/finish`),
  leaderboard: (period: 'all' | 'week') => request<Leaderboard>('GET', `/leaderboard?period=${period}`),
  linkAccount: (email: string, password: string) => request<Me>('POST', '/auth/link', { email, password }),
  deleteAccount: (password?: string) => request<{ ok: true }>('POST', '/account/delete', { password }),
  login: (email: string, password: string) =>
    request<Session>('POST', '/auth/login', { email, password }),
  authOptions: () => request<AuthOptions>('GET', '/auth/options'),
  googleStart: (challenge: string, returnTo: string) =>
    request<{ url: string }>('POST', '/auth/google/start', { challenge, returnTo }),
  googleFinish: (code: string, verifier: string) =>
    request<GoogleFinish>('POST', '/auth/google/finish', { code, verifier }),
  googleRegister: (ticket: string, nickname: string) =>
    request<Session>('POST', '/auth/google/register', { ticket, nickname }),
  googleLink: (code: string, verifier: string) => request<Me>('POST', '/auth/google/link', { code, verifier }),
  forgotPassword: (email: string) => request<{ ok: true }>('POST', '/auth/password/forgot', { email }),
  resetPassword: (email: string, code: string, password: string) =>
    request<Session>('POST', '/auth/password/reset', { email, code, password }),
  plans: () => request<{ plans: Plan[]; trialDays: number; devBilling: boolean }>('GET', '/subscription/plans'),
  purchase: (planId: Plan['id'], provider: 'dev' | 'apple' | 'google', receipt?: string) =>
    request<Me>('POST', '/subscription/purchase', { planId, provider, receipt }),
  battles: () => request<BattleRecord[]>('GET', '/battles'),
  quiz: () => request<QuizSummary>('GET', '/quiz'),
  startQuiz: (kind: QuizKind, category?: string) =>
    request<{ sessionId: number; kind: QuizKind; total: number }>('POST', '/quiz/sessions', { kind, category }),
  nextQuiz: (sessionId: number) => request<QuizNext>('POST', `/quiz/sessions/${sessionId}/next`),
  answerQuiz: (sessionId: number, n: number, choice: number | null, reason?: 'left_screen') =>
    request<QuizAnswer>('POST', `/quiz/sessions/${sessionId}/answer`, { n, choice, reason }),
  quizLeaderboard: (period: QuizPeriod) => request<QuizLeaderboard>('GET', `/quiz/leaderboard?period=${period}`),
  quizBattles: () => request<Omit<BattleRecord, 'stake'>[]>('GET', '/quiz/battles'),
};

/** 구독이 필요해서 거절된 요청인지 */
export function needsSubscription(e: unknown): boolean {
  return e instanceof ApiError && e.status === 402;
}
