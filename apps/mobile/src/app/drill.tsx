import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { DrillMode } from '@bm/core';
import { Drill, type DrillOutcome } from '@/components/drill';
import { Body, Button, Card, ErrorBox, Loading, Screen } from '@/components/ui';
import { api, needsSubscription, type AttemptStart, type Purpose } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { hasSpeechPermission, requestSpeechPermission, speechAvailable } from '@/lib/speech';
import { colors, space } from '@/constants/theme';

export default function DrillScreen() {
  const params = useLocalSearchParams<{ verseId: string; mode: DrillMode; purpose: Purpose; n?: string }>();
  const { setMe, refresh } = useAuth();
  const [start, setStart] = useState<AttemptStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paywall, setPaywall] = useState(false);
  // 음성 암송: 시간 제한이 시작되기 전에 마이크 권한을 먼저 받는다
  // (권한 창이 뜨는 것을 화면 이탈로 오인하지 않도록)
  const voice = params.mode === 'voice';
  const [mic, setMic] = useState<'checking' | 'need' | 'denied' | 'unavailable' | 'ok'>(voice ? 'checking' : 'ok');

  useEffect(() => {
    if (!voice) return;
    if (!speechAvailable()) {
      setMic('unavailable');
      return;
    }
    hasSpeechPermission().then((ok) => setMic(ok ? 'ok' : 'need'));
  }, [voice]);

  useEffect(() => {
    if (mic !== 'ok') return;
    setStart(null);
    setError(null);
    api
      .startAttempt(params.verseId, params.mode, params.purpose)
      .then(setStart)
      .catch((e) => {
        setError(e.message);
        setPaywall(needsSubscription(e));
      });
  }, [params.verseId, params.mode, params.purpose, params.n, mic]);

  const onOutcome = useCallback(
    (o: DrillOutcome) => {
      if (o.kind === 'result') setMe(o.result.me);
      else refresh();
    },
    [setMe, refresh],
  );

  if (error) {
    return (
      <Screen edges={[]}>
        <ErrorBox message={error} />
        {paywall ? <Button title="구독 안내 보기" kind="gold" onPress={() => router.push('/subscribe')} /> : null}
        <Button title="돌아가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }
  if (mic === 'unavailable' || mic === 'need' || mic === 'denied') {
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
          <Text style={{ fontSize: 48 }}>🎙️</Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.ink, marginTop: space(2), textAlign: 'center' }}>
            {mic === 'unavailable' ? '음성 인식을 쓸 수 없어요' : '마이크 권한이 필요해요'}
          </Text>
          <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(2) }}>
            {mic === 'unavailable'
              ? '이 기기나 환경(Expo Go, 일부 브라우저)에서는 음성 인식을 지원하지 않아요. 설치형 앱이나 크롬 브라우저에서 이용해 주세요.'
              : mic === 'denied'
                ? '권한이 거부되었어요. 휴대폰 설정 > MEMORA에서 마이크와 음성 인식을 허용해 주세요.'
                : '음성 암송은 마이크로 말씀을 듣고 받아 적어 채점해요. 녹음 파일은 저장하지 않아요.'}
          </Body>
        </Card>
        {mic === 'need' ? (
          <Button
            title="마이크 허용하고 시작"
            kind="gold"
            testID="mic-allow"
            onPress={async () => setMic((await requestSpeechPermission()) ? 'ok' : 'denied')}
          />
        ) : null}
        <Button title="돌아가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }
  if (!start) return <Loading />;

  return (
    <Screen edges={[]}>
      <Drill
        key={start.attemptId}
        start={start}
        onOutcome={onOutcome}
        renderFooter={(o) => {
          const passedCert = o.kind === 'result' && o.result.passed && start.purpose !== 'practice';
          return (
            <View style={{ gap: space(2), marginTop: space(2) }}>
              {!passedCert ? (
                <Button
                  title={start.purpose === 'practice' ? '한 번 더 연습' : '다시 도전'}
                  testID="retry"
                  onPress={() => router.setParams({ n: String(Date.now()) })}
                />
              ) : null}
              {!passedCert && start.purpose !== 'practice' ? (
                <Button
                  title="먼저 연습하기"
                  kind="secondary"
                  onPress={() => router.setParams({ purpose: 'practice', n: String(Date.now()) })}
                />
              ) : null}
              <Button title="구절로 돌아가기" kind="ghost" onPress={() => router.back()} />
            </View>
          );
        }}
      />
    </Screen>
  );
}
