import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MODE_LABEL } from '@bm/core';
import { Body, ErrorBox, Loading, Screen, TierBadge, Title } from '@/components/ui';
import { api, type VerseItem } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';

export default function Review() {
  const [due, setDue] = useState<VerseItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .verses()
      .then((vs) => setDue(vs.filter((v) => v.status === 'due')))
      .catch((e) => setError(e.message));
  }, []);
  useFocusEffect(load);

  return (
    <Screen edges={[]}>
      <Title sub="잊어버리기 전에 다시 새기면 오래 기억돼요. 복습 성공 시 +3P">복습할 구절</Title>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {!due && !error ? <Loading /> : null}
      {due?.length === 0 ? (
        <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(8) }}>
          🎉 오늘 복습을 모두 마쳤어요!
        </Body>
      ) : null}
      {due?.map((v) => (
        <Pressable
          key={v.id}
          onPress={() =>
            router.push({ pathname: '/drill', params: { verseId: v.id, mode: v.certifyMode, purpose: 'review' } })
          }
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space(3),
            backgroundColor: colors.card,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.line,
            padding: space(4),
            marginBottom: space(2),
            opacity: pressed ? 0.75 : 1,
          })}>
          <TierBadge tier={v.tier} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>{v.ref}</Text>
            <Body style={{ color: colors.inkSoft }}>{MODE_LABEL[v.certifyMode]}로 복습</Body>
          </View>
          <Text style={{ fontSize: 20, color: colors.primary }}>›</Text>
        </Pressable>
      ))}
    </Screen>
  );
}
