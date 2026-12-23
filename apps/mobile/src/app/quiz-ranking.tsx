import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Body, ErrorBox, Loading, Screen, TierBadge } from '@/components/ui';
import { api, type QuizLeaderboard, type QuizPeriod } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';

const TABS: { id: QuizPeriod; label: string; sub: string }[] = [
  { id: 'week', label: '최근 7일', sub: '최근 7일 동안 퀴즈 점수를 가장 많이 얻은 사람이 퀴즈왕이에요.' },
  { id: 'all', label: '전체', sub: '지금까지 모은 퀴즈 점수 순위예요.' },
  { id: 'battle', label: '대결', sub: '퀴즈 대결 레이팅 순위예요. 이기면 오르고 지면 내려가요.' },
];
const MEDALS = ['👑', '🥈', '🥉'];

export default function QuizRanking() {
  const [period, setPeriod] = useState<QuizPeriod>('week');
  const [data, setData] = useState<QuizLeaderboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    let current = true;
    setData(null);
    setError(null);
    api
      .quizLeaderboard(period)
      .then((d) => current && setData(d))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [period]);
  useFocusEffect(load);

  const unit = period === 'battle' ? '' : '점';
  return (
    <Screen edges={['bottom']}>
      <View style={styles.segment}>
        {TABS.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            testID={`quiz-rank-${t.id}`}
            onPress={() => setPeriod(t.id)}
            style={[styles.segBtn, period === t.id && styles.segOn]}>
            <Text style={[styles.segText, period === t.id && { color: '#fff' }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <Body style={{ color: colors.inkSoft, marginBottom: space(4) }}>{TABS.find((t) => t.id === period)!.sub}</Body>

      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {!data && !error ? <Loading /> : null}
      {data ? (
        <>
          <View style={[styles.row, styles.meRow]}>
            <Text style={[styles.rank, { color: '#fff' }]}>{data.me.rank ?? '-'}</Text>
            <Text style={[styles.name, { color: '#fff' }]} numberOfLines={1}>
              나 · {data.me.nickname}
            </Text>
            <TierBadge tier={data.me.level} />
            <Text style={[styles.score, { color: '#F2D59A' }]}>
              {data.me.score.toLocaleString()}
              {unit}
            </Text>
          </View>
          {data.entries.length === 0 ? (
            <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(6) }}>
              아직 순위가 없어요. 첫 번째 주인공이 되어 보세요!
            </Body>
          ) : null}
          {data.entries.map((e) => (
            <View key={e.id} style={[styles.row, e.id === data.me.id && { borderColor: colors.gold, borderWidth: 2 }]}>
              <Text style={styles.rank}>{e.rank! <= 3 ? MEDALS[e.rank! - 1] : e.rank}</Text>
              <Text style={styles.name} numberOfLines={1}>
                {e.nickname}
              </Text>
              <TierBadge tier={e.level} />
              <Text style={styles.score}>
                {e.score.toLocaleString()}
                {unit}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: space(3),
  },
  segBtn: { flex: 1, paddingVertical: space(2), borderRadius: radius.pill, alignItems: 'center' },
  segOn: { backgroundColor: colors.primary },
  segText: { fontSize: 14, fontWeight: '700', color: colors.inkSoft },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    marginBottom: space(2),
  },
  meRow: { backgroundColor: colors.primary, borderColor: colors.primary, marginBottom: space(4) },
  rank: { width: 32, fontSize: 18, fontWeight: '900', color: colors.ink, textAlign: 'center' },
  name: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink },
  score: { fontSize: 16, fontWeight: '900', color: '#8A6110', minWidth: 64, textAlign: 'right' },
});
