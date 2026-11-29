import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { DrillMode } from '@bm/core';

/** 서버 주소: EXPO_PUBLIC_API_URL > (웹) 현재 호스트 > (앱) Expo 개발 서버 호스트, 포트 4000 */
function resolveBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:4000`;
}

export const API_URL = resolveBaseUrl();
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

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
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
}

export interface VerseItem {
  id: string;
  tier: number;
  topic: string;
  ref: string;
  text: string;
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
  result: 'passed' | 'failed' | 'timeout';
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

// ---------- 호출 ----------

export const api = {
  register: (nickname: string) => request<{ token: string; user: Me }>('POST', '/auth/register', { nickname }),
  me: () => request<Me>('GET', '/me'),
  verses: () => request<VerseItem[]>('GET', '/verses'),
  startAttempt: (verseId: string, mode: DrillMode, purpose: Purpose, testId?: number) =>
    request<AttemptStart>('POST', '/attempts', { verseId, mode, purpose, testId }),
  submit: (attemptId: number, answer: string | string[]) =>
    request<AttemptResult>('POST', `/attempts/${attemptId}/submit`, { answer }),
  abort: (attemptId: number, reason: 'left_screen' | 'gave_up') =>
    request<{ result: string }>('POST', `/attempts/${attemptId}/abort`, { reason }),
  startPromotion: () => request<PromotionStart>('POST', '/promotion/start'),
  finishPromotion: (testId: number) => request<PromotionResult>('POST', `/promotion/${testId}/finish`),
  leaderboard: (period: 'all' | 'week') => request<Leaderboard>('GET', `/leaderboard?period=${period}`),
};
