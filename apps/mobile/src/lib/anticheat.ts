// 커닝 방지: 화면 이탈 감지, 화면 캡처·녹화 차단, 스크린샷 감지, 붙여넣기 감지
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

export type LeaveReason = 'left_screen' | 'screenshot';

/**
 * 인증·복습·승급 시험·대결 화면에서 사용한다.
 * - 앱 전환·홈 버튼·알림창(iOS inactive)·다른 탭 이동(웹) → onLeave('left_screen')
 * - Android: 화면 캡처·녹화·최근 앱 미리보기 차단 (FLAG_SECURE)
 * - iOS: 스크린샷을 찍으면 → onLeave('screenshot'), 녹화 중에는 화면이 가려짐
 */
export function useStrictScreen(enabled: boolean, onLeave: (reason: LeaveReason) => void) {
  const leaveRef = useRef(onLeave);
  leaveRef.current = onLeave;

  useEffect(() => {
    if (!enabled) return;
    const leave = (reason: LeaveReason) => leaveRef.current(reason);

    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') leave('left_screen');
    });

    let onVisibility: (() => void) | null = null;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      onVisibility = () => {
        if (document.visibilityState === 'hidden') leave('left_screen');
      };
      document.addEventListener('visibilitychange', onVisibility);
    }

    let screenshot: { remove: () => void } | null = null;
    if (Platform.OS !== 'web') {
      ScreenCapture.preventScreenCaptureAsync('strict').catch(() => undefined);
      if (Platform.OS === 'ios') screenshot = ScreenCapture.addScreenshotListener(() => leave('screenshot'));
    }

    return () => {
      appState.remove();
      if (onVisibility) document.removeEventListener('visibilitychange', onVisibility);
      screenshot?.remove();
      if (Platform.OS !== 'web') ScreenCapture.allowScreenCaptureAsync('strict').catch(() => undefined);
    };
  }, [enabled]);
}

/**
 * 한 번에 여러 글자가 들어오면 붙여넣기(또는 자동 입력)로 본다.
 * 한글 입력기는 한 번에 많아야 1~2글자를 바꾸므로 4글자 이상이면 의심.
 */
export function looksPasted(prev: string, next: string): boolean {
  return Array.from(next).length - Array.from(prev).length >= 4;
}
