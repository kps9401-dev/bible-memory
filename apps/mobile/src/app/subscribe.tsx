import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SUBSCRIPTION } from '@bm/core';
import { Body, Button, Card, Label, Screen, Title } from '@/components/ui';
import { api, type Plan } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

export default function Subscribe() {
  const me = useMe();
  const { setMe } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [devBilling, setDevBilling] = useState(false);
  const [selected, setSelected] = useState<Plan['id']>('yearly');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .plans()
        .then((r) => {
          setPlans(r.plans);
          setDevBilling(r.devBilling);
        })
        .catch((e) => setMessage(e.message));
    }, []),
  );

  const sub = me.subscription;
  const buy = async () => {
    setBusy(true);
    setMessage(null);
    try {
      // 실제 결제: 앱스토어/플레이스토어 결제 후 영수증을 서버에서 검증 (스토어 등록 후 연결)
      const provider = devBilling ? 'dev' : Platform.OS === 'ios' ? 'apple' : 'google';
      setMe(await api.purchase(selected, provider));
      setMessage('구독이 시작되었어요. 감사합니다!');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={[]}>
      <Title sub="모든 레벨·대결·랭킹을 제한 없이">MEMORA 구독</Title>

      <Card style={{ backgroundColor: sub.status === 'expired' ? colors.dangerSoft : colors.primarySoft }}>
        <Text style={styles.status} testID="sub-status">
          {sub.status === 'active'
            ? `구독 중 · ${new Date(sub.until!).toLocaleDateString('ko-KR')}까지`
            : sub.status === 'trial'
              ? `무료 체험 중 · ${sub.trialDaysLeft}일 남음`
              : '무료 체험이 끝났어요'}
        </Text>
        <Body style={{ color: colors.inkSoft, marginTop: space(1) }}>
          가입 후 {SUBSCRIPTION.trialDays}일 동안 모든 기능을 무료로 쓸 수 있어요.
        </Body>
      </Card>

      <Card>
        <Label>구독하면</Label>
        <Body>✓ {SUBSCRIPTION.freeMaxTier + 1}~5단계 구절 암송 인증과 Level 3 이상 승급</Body>
        <Body>✓ 1:1 · 팀 대결과 포인트 걸기</Body>
        <Body>✓ Level 10까지 400구절 전체와 연속 구절 암송</Body>
        <Label style={{ marginTop: space(3) }}>구독하지 않아도</Label>
        <Body style={{ color: colors.inkSoft }}>
          1~{SUBSCRIPTION.freeMaxTier}단계 구절 연습·인증, 복습, 랭킹 보기는 계속 무료예요.
        </Body>
      </Card>

      {plans.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => setSelected(p.id)}
          style={[styles.plan, selected === p.id && styles.planOn]}
          testID={`plan-${p.id}`}>
          <View style={{ flex: 1 }}>
            <Text style={styles.planTitle}>{p.label}</Text>
            <Body style={{ color: colors.inkSoft }}>
              {p.id === 'yearly' ? `월 ${Math.round(p.priceKrw / 12).toLocaleString()}원 꼴 · 38% 할인` : '언제든 해지 가능'}
            </Body>
          </View>
          <Text style={styles.price}>{p.priceKrw.toLocaleString()}원</Text>
        </Pressable>
      ))}

      {message ? <Body style={{ textAlign: 'center', marginVertical: space(2) }}>{message}</Body> : null}
      <Button
        title={sub.status === 'active' ? '구독 연장하기' : '구독하기'}
        kind="gold"
        onPress={buy}
        loading={busy}
        testID="subscribe-buy"
      />
      {devBilling ? (
        <Body style={{ textAlign: 'center', color: colors.muted, marginTop: space(2), fontSize: 12 }}>
          개발 서버: 실제 결제 없이 구독이 활성화돼요.
        </Body>
      ) : null}
      <Button title="닫기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 18, fontWeight: '800', color: colors.ink },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.line,
    padding: space(4),
    marginBottom: space(2),
  },
  planOn: { borderColor: colors.gold, backgroundColor: colors.goldSoft },
  planTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  price: { fontSize: 18, fontWeight: '900', color: colors.primary },
});
