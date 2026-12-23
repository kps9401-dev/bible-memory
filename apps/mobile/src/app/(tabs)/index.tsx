import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GAME_UNLOCK_LEVEL } from '@bm/core';
import { Body, Button, Card, Label, ProgressBar, Screen, TierBadge } from '@/components/ui';
import { api, type VerseItem } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

export default function Home() {
  const { refresh, error } = useAuth();
  const me = useMe();
  const [next, setNext] = useState<VerseItem | null>(null);

  useFocusEffect(
    useCallback(() => {
      refresh();
      api
        .verses()
        .then((vs) => setNext(vs.find((v) => v.status === 'new') ?? null))
        .catch(() => undefined);
    }, [refresh]),
  );

  const nl = me.nextLevel;
  return (
    <Screen>
      <View style={styles.greet}>
        <View>
          <Text style={styles.hello}>{me.nickname}님, 샬롬!</Text>
          <Text style={styles.streak}>
            {me.streak > 0 ? `🔥 ${me.streak}일 연속 암송 중` : '오늘 첫 암송으로 연속 기록을 시작하세요'}
          </Text>
        </View>
      </View>

      {error ? <Body style={{ color: colors.danger, marginBottom: space(2) }}>{error}</Body> : null}

      {me.subscription.status === 'expired' || (me.subscription.status === 'trial' && me.subscription.trialDaysLeft <= 7) ? (
        <Pressable onPress={() => router.push('/subscribe')}>
          <Card style={{ backgroundColor: colors.goldSoft, borderColor: colors.gold }}>
            <Body style={{ fontWeight: '700' }}>
              {me.subscription.status === 'expired'
                ? '무료 체험이 끝났어요. 구독하고 모든 레벨과 대결을 이용하세요 ›'
                : `무료 체험이 ${me.subscription.trialDaysLeft}일 남았어요 ›`}
            </Body>
          </Card>
        </Pressable>
      ) : null}

      {/* 레벨 카드 */}
      <View style={styles.levelCard}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.levelSmall}>나의 암송 레벨</Text>
            <Text style={styles.level} testID="home-level">
              Level {me.level}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.levelSmall}>포인트 · 전체 {me.rank}위</Text>
            <Text style={styles.points} testID="home-points">
              {me.points.toLocaleString()}P
            </Text>
          </View>
        </View>
        {nl ? (
          <View style={{ marginTop: space(4) }}>
            <View style={[styles.rowBetween, { marginBottom: space(2) }]}>
              <Text style={styles.levelSmall}>Level {nl.level}까지</Text>
              <Text style={styles.levelSmall}>
                암송 {me.memorized} / {nl.required}구절
              </Text>
            </View>
            <ProgressBar value={me.memorized / nl.required} />
            {nl.canPromote ? (
              <Button
                title={`Level ${nl.level} 승급 시험 보기`}
                kind="gold"
                onPress={() => router.push('/promotion')}
                style={{ marginTop: space(4) }}
                testID="promotion-button"
              />
            ) : null}
          </View>
        ) : (
          <Text style={[styles.levelSmall, { marginTop: space(3) }]}>
            👑 최고 레벨 달성! 복습으로 말씀을 지키고 대결에서 실력을 겨뤄 보세요.
          </Text>
        )}
      </View>

      {/* 오늘의 복습 */}
      <Pressable onPress={() => router.push('/review')} disabled={me.dueReviews === 0}>
        <Card style={styles.rowCard}>
          <Text style={styles.cardIcon}>🔁</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>오늘의 복습</Text>
            <Body style={{ color: colors.inkSoft }}>
              {me.dueReviews > 0
                ? `${me.dueReviews}구절을 복습할 때예요. 잊기 전에 다시 새겨요!`
                : '복습할 구절이 없어요. 암송 인증 후 1·3·7·14·30일 간격으로 복습해요.'}
            </Body>
          </View>
          {me.dueReviews > 0 ? <Text style={styles.count}>{me.dueReviews}</Text> : null}
        </Card>
      </Pressable>

      {/* 다음 암송 구절 */}
      {next ? (
        <Pressable onPress={() => router.push({ pathname: '/verse/[id]', params: { id: next.id } })}>
          <Card>
            <View style={[styles.rowBetween, { marginBottom: space(2) }]}>
              <Label style={{ marginBottom: 0 }}>다음 암송 구절 추천</Label>
              <TierBadge tier={next.tier} />
            </View>
            <Text style={styles.cardTitle}>{next.ref}</Text>
            <Body style={{ color: colors.inkSoft }} >
              {next.text.length > 48 ? `${next.text.slice(0, 48)}…` : next.text}
            </Body>
          </Card>
        </Pressable>
      ) : null}

      {/* 성경퀴즈 */}
      <Pressable onPress={() => router.push('/quiz')} testID="home-quiz">
        <Card style={styles.rowCard}>
          <Text style={styles.cardIcon}>💡</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>성경퀴즈</Text>
            <Body style={{ color: colors.inkSoft }}>매일 새로운 오늘의 퀴즈를 풀고 퀴즈왕에 도전하세요!</Body>
          </View>
        </Card>
      </Pressable>

      {/* 게임 모드 */}
      <Pressable onPress={() => router.push('/battle')}>
        <Card style={[styles.rowCard, !me.gameUnlocked && { opacity: 0.7 }]}>
          <Text style={styles.cardIcon}>{me.gameUnlocked ? '⚔️' : '🔒'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>대결 모드</Text>
            <Body style={{ color: colors.inkSoft }}>
              {me.gameUnlocked
                ? `1:1 · 팀 대결에 도전하세요! 판돈 ${me.battleStake}P · 레이팅 ${me.rating}`
                : `Level ${GAME_UNLOCK_LEVEL}이 되면 다른 사람과 암송 대결을 할 수 있어요.`}
            </Body>
          </View>
        </Card>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  greet: { marginBottom: space(4), marginTop: space(2) },
  hello: { fontSize: 24, fontWeight: '800', color: colors.ink },
  streak: { fontSize: 14, color: colors.inkSoft, marginTop: space(1) },
  levelCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: space(5),
    marginBottom: space(3),
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  levelSmall: { color: '#C9D3EA', fontSize: 13, fontWeight: '600' },
  level: { color: '#fff', fontSize: 34, fontWeight: '900', letterSpacing: -1 },
  points: { color: '#F2D59A', fontSize: 26, fontWeight: '900' },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  cardIcon: { fontSize: 28 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, marginBottom: 2 },
  count: {
    fontSize: 18,
    fontWeight: '900',
    color: '#fff',
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    minWidth: 32,
    textAlign: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: 'hidden',
  },
});
