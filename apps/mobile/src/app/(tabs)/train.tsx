import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MAX_LEVEL, MODE_LABEL, PROMOTION_REQUIREMENT } from '@bm/core';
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
  const [query, setQuery] = useState('');
  const [openLocked, setOpenLocked] = useState<Set<number>>(new Set());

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
    const q = query.trim().replace(/\s/g, '');
    const shown = verses.filter(
      (v) =>
        (filter === 'all'
          ? true
          : filter === 'memorized'
            ? v.status === 'memorized' || v.status === 'due'
            : v.status === filter) &&
        (!q || [v.ref, v.id, v.topic, v.text].some((x) => x.replace(/\s/g, '').includes(q))),
    );
    return Array.from({ length: MAX_LEVEL }, (_, i) => i + 1)
      .map((tier) => ({ tier, items: shown.filter((v) => v.tier === tier) }))
      .filter((g) => g.items.length > 0);
  }, [verses, filter, query]);

  return (
    <Screen>
      <Title sub={`암송 구절 ${verses?.length ?? 400}개 · 인증 ${me.memorized}구절`}>자기수련</Title>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="구절·주제·본문 검색 (예: 시편 23, 사랑, 평안)"
        placeholderTextColor={colors.muted}
        style={styles.search}
        testID="verse-search"
      />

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
        // 잠긴 단계는 검색 중이 아니면 접어 둔다 (펼쳐서 미리 볼 수 있음)
        const collapsed = locked && !query.trim() && !openLocked.has(tier);
        return (
          <View key={tier} style={{ marginBottom: space(4) }}>
            <Pressable
              style={styles.groupHead}
              disabled={!locked}
              onPress={() => {
                const next = new Set(openLocked);
                if (next.has(tier)) next.delete(tier);
                else next.add(tier);
                setOpenLocked(next);
              }}>
              <TierBadge tier={tier} />
              <Text style={styles.groupTitle}>
                {tier}단계 · {items.length}구절
              </Text>
              <Text style={styles.groupMeta}>
                {MODE_LABEL[sample.certifyMode]}
                {locked ? ` · 🔒 Lv.${tier}부터 ${collapsed ? '▾' : '▴'}` : ''}
              </Text>
            </Pressable>
            {collapsed ? null : items.map((v) => (
              <Pressable
                key={v.id}
                testID={`verse-${v.id}`}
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
                  <Body style={{ color: colors.inkSoft }}>{preview(v.text)}</Body>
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
        승급에 필요한 누적 암송:{' '}
        {Object.entries(PROMOTION_REQUIREMENT)
          .map(([lv, n]) => `Lv.${Number(lv) + 1} ${n}구절`)
          .join(' · ')}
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
  search: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    fontSize: 15,
    color: colors.ink,
    marginBottom: space(3),
  },
});
