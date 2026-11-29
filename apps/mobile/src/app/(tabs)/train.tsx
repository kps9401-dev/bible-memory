import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MODE_LABEL, PROMOTION_REQUIREMENT } from '@bm/core';
import { Body, ErrorBox, Label, Loading, Pill, Screen, TierBadge, Title } from '@/components/ui';
import { api, type VerseItem } from '@/lib/api';
import { STATUS_UI } from '@/lib/status';
import { useMe } from '@/lib/auth';
import { colors, radius, space, TIER_COLORS } from '@/constants/theme';

type Filter = 'all' | 'new' | 'due' | 'memorized';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'new', label: '암송 전' },
  { key: 'due', label: '복습 필요' },
  { key: 'memorized', label: '암송 완료' },
];

export default function Train() {
  const me = useMe();
  const [verses, setVerses] = useState<VerseItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(() => {
    api
      .verses()
      .then((v) => {
        setVerses(v);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, []);
  useFocusEffect(load);

  const groups = useMemo(() => {
    if (!verses) return [];
    const shown = verses.filter((v) =>
      filter === 'all' ? true : filter === 'memorized' ? v.status === 'memorized' || v.status === 'due' : v.status === filter,
    );
    return [1, 2, 3, 4, 5]
      .map((tier) => ({ tier, items: shown.filter((v) => v.tier === tier) }))
      .filter((g) => g.items.length > 0);
  }, [verses, filter]);

  return (
    <Screen>
      <Title sub={`암송 구절 ${verses?.length ?? 100}개 · 인증 ${me.memorized}구절`}>자기수련</Title>

      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable
            key={f.key}
            onPress={() => setFilter(f.key)}
            style={[styles.filter, filter === f.key && styles.filterOn]}>
            <Text style={[styles.filterText, filter === f.key && styles.filterTextOn]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>

      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {!verses && !error ? <Loading /> : null}

      {groups.map(({ tier, items }) => {
        const locked = tier > me.level;
        const sample = items[0];
        return (
          <View key={tier} style={{ marginBottom: space(4) }}>
            <View style={styles.groupHead}>
              <TierBadge tier={tier} />
              <Text style={styles.groupTitle}>{tier}단계 구절</Text>
              <Text style={styles.groupMeta}>
                인증: {MODE_LABEL[sample.certifyMode]}
                {locked ? ` · Level ${tier}부터` : ''}
              </Text>
            </View>
            {items.map((v) => (
              <Pressable
                key={v.id}
                testID={`verse-${v.id}`}
                disabled={v.status === 'locked'}
                onPress={() => router.push({ pathname: '/verse/[id]', params: { id: v.id } })}
                style={({ pressed }) => [
                  styles.item,
                  { borderLeftColor: TIER_COLORS[tier] },
                  v.status === 'locked' && { opacity: 0.55 },
                  pressed && { opacity: 0.75 },
                ]}>
                <View style={{ flex: 1 }}>
                  <View style={styles.itemHead}>
                    <Text style={styles.itemRef}>{v.ref}</Text>
                    <Text style={styles.topic}>#{v.topic}</Text>
                  </View>
                  <Body style={{ color: colors.inkSoft }}>
                    {v.status === 'locked' ? '레벨을 올리면 열려요' : preview(v.text)}
                  </Body>
                </View>
                <Pill {...STATUS_UI[v.status]} />
              </Pressable>
            ))}
          </View>
        );
      })}

      {verses && groups.length === 0 ? (
        <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(6) }}>해당하는 구절이 없어요.</Body>
      ) : null}

      <Label style={{ textAlign: 'center', marginTop: space(2) }}>
        승급 조건: Lv.1→2 {PROMOTION_REQUIREMENT[1]}구절 · Lv.2→3 {PROMOTION_REQUIREMENT[2]}구절 · Lv.3→4{' '}
        {PROMOTION_REQUIREMENT[3]}구절 · Lv.4→5 {PROMOTION_REQUIREMENT[4]}구절
      </Label>
    </Screen>
  );
}

function preview(text: string) {
  return text.length > 34 ? `${text.slice(0, 34)}…` : text;
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: space(2), marginBottom: space(4), flexWrap: 'wrap' },
  filter: {
    paddingHorizontal: space(3),
    paddingVertical: space(2),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  filterOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { fontSize: 13, fontWeight: '700', color: colors.inkSoft },
  filterTextOn: { color: '#fff' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginBottom: space(2) },
  groupTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  groupMeta: { fontSize: 12, color: colors.inkSoft, marginLeft: 'auto' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderLeftWidth: 4,
    padding: space(3),
    marginBottom: space(2),
  },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginBottom: 2 },
  itemRef: { fontSize: 15, fontWeight: '800', color: colors.ink },
  topic: { fontSize: 12, color: colors.gold, fontWeight: '700' },
});
