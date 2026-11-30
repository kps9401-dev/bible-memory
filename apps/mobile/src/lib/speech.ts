// 음성 인식: iOS·Android는 기기 내장 인식기, 웹은 브라우저(크롬) 음성 인식을 사용한다.
// Expo Go처럼 네이티브 모듈이 없는 환경에서는 사용할 수 없다고 알려준다.
import type { ExpoSpeechRecognitionModule as ModuleType } from 'expo-speech-recognition';

type SpeechModule = typeof ModuleType;

let mod: SpeechModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require('expo-speech-recognition').ExpoSpeechRecognitionModule as SpeechModule;
} catch {
  mod = null; // Expo Go 등: 네이티브 모듈 없음
}

export function speechAvailable(): boolean {
  try {
    return !!mod && mod.isRecognitionAvailable();
  } catch {
    return false;
  }
}

export async function hasSpeechPermission(): Promise<boolean> {
  if (!mod) return false;
  try {
    return (await mod.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function requestSpeechPermission(): Promise<boolean> {
  if (!mod) return false;
  try {
    return (await mod.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export interface SpeechHandlers {
  onResult: (transcript: string, isFinal: boolean) => void;
  onEnd: () => void;
  onError: (message: string) => void;
}

const ERROR_TEXT: Record<string, string> = {
  'no-speech': '말소리가 들리지 않았어요. 다시 말해 주세요.',
  'not-allowed': '마이크 또는 음성 인식 권한이 없어요. 설정에서 허용해 주세요.',
  'audio-capture': '마이크를 사용할 수 없어요.',
  network: '음성 인식 서버에 연결할 수 없어요. 네트워크를 확인해 주세요.',
  'language-not-supported': '이 기기에서 한국어 음성 인식을 지원하지 않아요.',
  'service-not-allowed': '이 기기에서 음성 인식을 사용할 수 없어요.',
  busy: '음성 인식기가 사용 중이에요. 잠시 후 다시 시도해 주세요.',
};

/**
 * 한국어 음성 인식을 시작한다. 구절의 어절을 힌트로 넘겨 옛말 표기 인식률을 높인다.
 * 돌려준 함수를 부르면 리스너를 정리한다.
 */
export function startListening(hints: string[], handlers: SpeechHandlers): () => void {
  if (!mod) {
    handlers.onError('이 환경에서는 음성 인식을 쓸 수 없어요.');
    return () => undefined;
  }
  const subs = [
    mod.addListener('result', (e) => {
      const transcript = e.results[0]?.transcript ?? '';
      handlers.onResult(transcript, e.isFinal);
    }),
    mod.addListener('end', () => handlers.onEnd()),
    mod.addListener('error', (e) => {
      if (e.error === 'aborted') return;
      handlers.onError(ERROR_TEXT[e.error] ?? `음성 인식 오류: ${e.message || e.error}`);
    }),
  ];
  try {
    mod.start({
      lang: 'ko-KR',
      interimResults: true,
      continuous: true,
      maxAlternatives: 1,
      addsPunctuation: false,
      contextualStrings: Array.from(new Set(hints)).slice(0, 100),
      iosTaskHint: 'dictation',
    });
  } catch (e) {
    handlers.onError((e as Error).message);
  }
  return () => subs.forEach((s) => s.remove());
}

export function stopListening() {
  try {
    mod?.stop();
  } catch {
    // 이미 멈춤
  }
}

export function abortListening() {
  try {
    mod?.abort();
  } catch {
    // 이미 멈춤
  }
}
