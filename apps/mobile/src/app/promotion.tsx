import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { MODE_LABEL } from '@bm/core';
import { Drill, type DrillOutcome } from '@/components/drill';
import { Body, Button, Card, ErrorBox, Label, Loading, ProgressBar, Screen, Title } from '@/components/ui';
import { api, needsSubscription, type AttemptStart, type PromotionResult, type PromotionStart } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { colors, space } from '@/constants/theme';

type Phase =
  | { kind: 'intro' }
  | { kind: 'question'; index: number; start: AttemptStart | null }
  | { kind: 'failed_leave' }
  | { kind: 'done'; result: PromotionResult };

export default function Promotion() {
  const me = useMe();
  const { setMe, refresh } = useAuth();
  const [test, setTest] = useState<PromotionStart | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' });
  const [passedCount, setPassedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [paywall, setPaywall] = useState(false);
  const [busy, setBusy] = useState(false);

  const begin = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = await api.startPromotion();
      setTest(t);
      setPassedCount(0);
      setPhase({ kind: 'question', index: 0, start: null });
    } catch (e) {
      setError((e as Error).message);
      setPaywall(needsSubscription(e));
    } finally {
      setBusy(false);
    }
  };

  // 문제마다 서버에서 시도를 발급받는다
  const index = phase.kind === 'question' ? phase.index : -1;
  useEffect(() => {
    if (!test || index < 0) return;
    const q = test.questions[index];
    api
      .startAttempt(q.verseId, q.mode, 'promotion', test.testId)
      .then((start) => setPhase({ kind: 'question', index, start }))
      .catch((e) => setError(e.message));
  }, [test, index]);

  const finish = useCallback(async () => {
    if (!test) return;
    setBusy(true);
    try {
      const result = await api.finishPromotion(test.testId);
      setMe(result.me);
      setPhase({ kind: 'done', result });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [test, setMe]);

  const onOutcome = useCallback(
    (o: DrillOutcome) => {
      if (o.kind === 'result' && o.result.passed) setPassedCount((n) => n + 1);
      if (o.kind === 'left') {
        refresh();
        setPhase({ kind: 'failed_leave' });
      }
    },
    [refresh],
  );

  if (error) {
    return (
      <Screen edges={[]}>
        <ErrorBox message={error} />
        {paywall ? <Button title="구독 안내 보기" kind="gold" onPress={() => router.replace('/subscribe')} /> : null}
        <Button title="홈으로" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }

  if (phase.kind === 'intro') {
    const to = me.nextLevel?.level ?? me.level + 1;
    return (
      <Screen edges={[]}>
        <Title sub={`Level ${me.level} → Level ${to}`}>승급 시험</Title>
        <Card>
          <Label>시험 규칙</Label>
          <Body>• 지금까지 암송 인증한 구절 중 최대 10구절이 무작위로 출제돼요.</Body>
          <Body>• 각 구절은 인증 때와 같은 방식(단계별 모드)과 제한 시간으로 풀어요.</Body>
          <Body>• 80% 이상 맞히면 승급하고 +200P를 받아요.</Body>
          <Body style={{ color: colors.danger, fontWeight: '700', marginTop: space(2) }}>
            • 시험 중 앱을 벗어나면 시험 전체가 즉시 실패해요.
          </Body>
        </Card>
        <Button title="시험 시작" kind="gold" onPress={begin} loading={busy} testID="promotion-start" />
      </Screen>
    );
  }

  if (phase.kind === 'failed_leave') {
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
          <Text style={{ fontSize: 48 }}>🚫</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.ink, marginTop: space(2) }}>
            승급 시험 실패
          </Text>
          <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(2) }}>
            시험 중 화면을 벗어나 시험이 종료되었어요. 준비가 되면 다시 도전하세요.
          </Body>
        </Card>
        <Button title="홈으로" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (phase.kind === 'done') {
    const r = phase.result;
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
          <Text style={{ fontSize: 56 }}>{r.passed ? '👑' : '📖'}</Text>
          <Text style={{ fontSize: 26, fontWeight: '900', color: colors.ink, marginTop: space(2) }} testID="promotion-result">
            {r.passed ? `Level ${r.me.level} 달성!` : '아쉽게 탈락했어요'}
          </Text>
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
            {r.total}문제 중 {r.correct}문제 정답 (통과 기준 {r.needed}문제)
          </Body>
          {r.passed ? (
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.gold, marginTop: space(3) }}>+200P</Text>
          ) : null}
        </Card>
        <Button title="홈으로" onPress={() => router.back()} />
      </Screen>
    );
  }

  // 문제 풀이 중
  if (!test || !phase.start) return <Loading />;
  const isLast = phase.index === test.questions.length - 1;
  return (
    <Screen edges={[]}>
      <View style={{ marginBottom: space(4) }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: space(2) }}>
          <Label style={{ marginBottom: 0 }}>
            문제 {phase.index + 1} / {test.questions.length} · {MODE_LABEL[test.questions[phase.index].mode]}
          </Label>
          <Label style={{ marginBottom: 0 }}>정답 {passedCount}</Label>
        </View>
        <ProgressBar value={phase.index / test.questions.length} color={colors.primary} />
      </View>
      <Drill
        key={phase.start.attemptId}
        start={phase.start}
        onOutcome={onOutcome}
        renderFooter={() =>
          isLast ? (
            <Button title="결과 보기" kind="gold" onPress={finish} loading={busy} testID="promotion-finish" />
          ) : (
            <Button
              title="다음 문제"
              testID="promotion-next"
              onPress={() => setPhase({ kind: 'question', index: phase.index + 1, start: null })}
            />
          )
        }
      />
    </Screen>
  );
}
