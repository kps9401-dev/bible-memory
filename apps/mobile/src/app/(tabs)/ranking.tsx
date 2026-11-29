import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Body, ErrorBox, Loading, Screen, TierBadge, Title } from '@/components/ui';
import { api, type Leaderboard, type LeaderboardEntry } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';

const MEDALS = ['🥇', '🥈', '🥉'];

export default function Ranking() {
  const [period, setPeriod] = useState<'all' | 'week'>('all');
  const [data, setData] = useState<Leaderboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .leaderboard(period)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, [period]);
  useFocusEffect(load);

  return (
    <Screen>
      <Title sub="포인트를 모아 순위를 올려 보세요">랭킹</Title>
      <View style={styles.segment}>
        {(['all', 'week'] as const).map((p) => (
          <Pressable key={p} onPress={() => setPeriod(p)} style={[styles.segBtn, period === p && styles.segOn]}>
            <Text style={[styles.segText, period === p && { color: '#fff' }]}>{p === 'all' ? '전체' : '최근 7일'}</Text>
          </Pressable>
        ))}
      </View>

      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {!data && !error ? <Loading /> : null}

      {data ? (
        <>
          <View style={[styles.row, styles.meRow]}>
            <Text style={[styles.rank, { color: '#fff' }]}>{data.me.rank ?? '-'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: '#fff' }]}>나 · {data.me.nickname}</Text>
            </View>
            <TierBadge tier={Math.min(data.me.level, 5)} />
            <Text style={[styles.points, { color: '#F2D59A' }]}>{data.me.points.toLocaleString()}P</Text>
          </View>

          {data.entries.length === 0 ? (
            <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(6) }}>
              이 기간에 포인트를 얻은 사람이 아직 없어요.
            </Body>
          ) : null}
          {data.entries.map((e) => (
            <Row key={e.id} e={e} mine={e.id === data.me.id} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

function Row({ e, mine }: { e: LeaderboardEntry; mine: boolean }) {
  const r = e.rank ?? 0;
  return (
    <View style={[styles.row, mine && { borderColor: colors.gold, borderWidth: 2 }]}>
      <Text style={styles.rank}>{r <= 3 ? MEDALS[r - 1] : r}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{e.nickname}</Text>
      </View>
      <TierBadge tier={Math.min(e.level, 5)} />
      <Text style={styles.points}>{e.points.toLocaleString()}P</Text>
    </View>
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
    marginBottom: space(4),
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
  name: { fontSize: 16, fontWeight: '700', color: colors.ink },
  points: { fontSize: 16, fontWeight: '900', color: colors.gold, minWidth: 64, textAlign: 'right' },
});
