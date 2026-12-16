import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BIBLE_ATTRIBUTION, getVerse } from '@bm/core';
import { Body, Card, ErrorBox, Label, Loading, Screen } from '@/components/ui';
import { api, type Explanation } from '@/lib/api';
import { colors, space } from '@/constants/theme';

/** 구절 설명: 배경 · 의미 · 묵상 */
export default function Explain() {
  const { verseId } = useLocalSearchParams<{ verseId: string }>();
  const verse = verseId ? getVerse(verseId) : undefined;
  const [data, setData] = useState<Explanation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!verseId) return;
    setError(null);
    api
      .explanation(verseId)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [verseId]);
  useEffect(load, [load]);

  if (error) {
    return (
      <Screen edges={['bottom']}>
        <ErrorBox message={error} onRetry={load} />
      </Screen>
    );
  }
  if (!data) return <Loading />;

  return (
    <Screen edges={['bottom']}>
      <Text style={styles.ref}>{data.ref}</Text>
      {verse ? (
        <Card>
          <Text style={styles.verseText}>{verse.text}</Text>
          <Text style={styles.attr}>{BIBLE_ATTRIBUTION}</Text>
        </Card>
      ) : null}

      <Section icon="🏛️" title="배경" text={data.background} />
      <Section icon="💡" title="의미" text={data.meaning} />
      <Section icon="🙏" title="묵상" text={data.reflection} />

      <Body style={styles.notice}>{data.notice}</Body>
    </Screen>
  );
}

function Section({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <Card>
      <View style={styles.sectionHead}>
        <Text style={styles.icon}>{icon}</Text>
        <Label style={{ marginBottom: 0 }}>{title}</Label>
      </View>
      <Body style={styles.sectionText}>{text}</Body>
    </Card>
  );
}

const styles = StyleSheet.create({
  ref: { fontSize: 26, fontWeight: '900', color: colors.ink, letterSpacing: -0.5 },
  verseText: { fontSize: 18, lineHeight: 30, color: colors.ink },
  attr: { fontSize: 11, color: colors.muted, marginTop: space(2) },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginBottom: space(2) },
  icon: { fontSize: 18 },
  sectionText: { fontSize: 16, lineHeight: 27 },
  notice: { fontSize: 12, lineHeight: 19, color: colors.inkSoft, textAlign: 'center' },
});
