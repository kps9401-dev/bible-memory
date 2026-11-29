import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { DrillMode } from '@bm/core';
import { Drill, type DrillOutcome } from '@/components/drill';
import { Button, ErrorBox, Loading, Screen } from '@/components/ui';
import { api, needsSubscription, type AttemptStart, type Purpose } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space } from '@/constants/theme';

export default function DrillScreen() {
  const params = useLocalSearchParams<{ verseId: string; mode: DrillMode; purpose: Purpose; n?: string }>();
  const { setMe, refresh } = useAuth();
  const [start, setStart] = useState<AttemptStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paywall, setPaywall] = useState(false);

  useEffect(() => {
    setStart(null);
    setError(null);
    api
      .startAttempt(params.verseId, params.mode, params.purpose)
      .then(setStart)
      .catch((e) => {
        setError(e.message);
        setPaywall(needsSubscription(e));
      });
  }, [params.verseId, params.mode, params.purpose, params.n]);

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
