import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { api, type GoogleFinish, type Me } from './api';

/**
 * Google 로그인 (서버를 거치는 방식: apps/server/src/account-auth.ts)
 * 1) startGoogle: 브라우저로 Google 로그인 화면을 연다
 * 2) 로그인이 끝나면 /google-login 화면으로 돌아온다 (앱은 biblememory:// 링크, 웹은 같은 주소)
 * 3) 그 화면이 finishGoogle로 마무리한다
 */
type Intent = 'login' | 'link';
interface Pending {
  verifier: string;
  intent: Intent;
}
const PENDING_KEY = 'bm.google';

export type GoogleOutcome = ({ intent: 'login' } & GoogleFinish) | { intent: 'link'; me: Me };

export async function startGoogle(intent: Intent): Promise<void> {
  const bytes = Crypto.getRandomBytes(32);
  const verifier = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
  const web = Platform.OS === 'web';
  const returnTo = web ? `${window.location.origin}/google-login` : Linking.createURL('google-login');
  const { url } = await api.googleStart(challenge, returnTo);
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, intent } satisfies Pending));

  if (web) {
    // 팝업은 아이패드 사파리에서 막히기 쉬우므로 지금 화면에서 이동한다
    window.location.assign(url);
    return;
  }
  const result = await WebBrowser.openAuthSessionAsync(url, returnTo);
  // 안드로이드는 돌아오는 링크를 expo-router가 바로 /google-login 으로 연다. iOS는 결과로만 받으므로 직접 연다.
  if (Platform.OS === 'ios' && result.type === 'success') {
    const { queryParams } = Linking.parse(result.url);
    router.replace({
      pathname: '/google-login',
      params: { code: String(queryParams?.code ?? ''), error: String(queryParams?.error ?? '') },
    });
  }
}

/** code는 한 번만 쓸 수 있으므로, 화면이 다시 그려져도 같은 결과를 돌려준다 */
const finished = new Map<string, Promise<GoogleOutcome>>();

export function finishGoogle(code: string): Promise<GoogleOutcome> {
  let outcome = finished.get(code);
  if (!outcome) {
    outcome = finish(code);
    finished.set(code, outcome);
  }
  return outcome;
}

async function finish(code: string): Promise<GoogleOutcome> {
  const saved = await AsyncStorage.getItem(PENDING_KEY);
  await AsyncStorage.removeItem(PENDING_KEY);
  if (!saved) throw new Error('로그인 시간이 지났어요. 처음부터 다시 시도해 주세요.');
  const { verifier, intent } = JSON.parse(saved) as Pending;
  if (intent === 'link') return { intent, me: await api.googleLink(code, verifier) };
  return { intent, ...(await api.googleFinish(code, verifier)) };
}
