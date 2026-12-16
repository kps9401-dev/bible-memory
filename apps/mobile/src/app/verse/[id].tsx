import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MODE_DIFFICULTY, MODE_LABEL, splitWords, timeLimitSec, type DrillMode } from '@bm/core';
import { Body, Button, Card, ErrorBox, Label, Loading, Pill, Screen, TierBadge } from '@/components/ui';
import { api, type Purpose, type VerseItem } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { speechAvailable } from '@/lib/speech';
import { STATUS_UI } from '@/lib/status';
import { colors, radius, space } from '@/constants/theme';

const VOICE_OK = speechAvailable();
// 음성 인식을 쓸 수 없는 환경(Expo Go, 일부 브라우저)에서는 음성 암송을 숨긴다
const MODES: DrillMode[] = VOICE_OK ? ['order', 'initials', 'full', 'voice'] : ['order', 'initials', 'full'];

/** 읽기 단계: 0 전체 보기 → 1 절반 가리기 → 2 첫 글자만 → 3 모두 가리기 */
const HIDE_LABELS = ['전체 보기', '절반 가리기', '첫 글자만', '모두 가리기'];

export default function VerseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const [verse, setVerse] = useState<VerseItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hide, setHide] = useState(0);

  const load = useCallback(() => {
    api
      .verses()
      .then((vs) => {
        const v = vs.find((x) => x.id === id);
        if (!v) setError('구절을 찾을 수 없습니다.');
        setVerse(v ?? null);
      })
      .catch((e) => setError(e.message));
  }, [id]);
  useFocusEffect(load);

  const words = useMemo(() => (verse ? splitWords(verse.text) : []), [verse]);

  if (error) {
    return (
      <Screen edges={[]}>
        <ErrorBox message={error} onRetry={load} />
      </Screen>
    );
  }
  if (!verse) return <Loading />;

  const go = (mode: DrillMode, purpose: Purpose) =>
    router.push({ pathname: '/drill', params: { verseId: verse.id, mode, purpose } });

  const certModes = MODES.filter((m) => MODE_DIFFICULTY[m] >= MODE_DIFFICULTY[verse.certifyMode]);

  return (
    <Screen edges={[]}>
      <View style={styles.head}>
        <TierBadge tier={verse.tier} />
        <Text style={styles.topic}>#{verse.topic}</Text>
        {verse.verseEnd ? (
          <Pill text={`연속 ${verse.verseEnd - verse.verse + 1}절`} color={colors.primary} bg={colors.primarySoft} />
        ) : null}
        <View style={{ marginLeft: 'auto' }}>
          <Pill {...STATUS_UI[verse.status]} />
        </View>
      </View>
      <Text style={styles.ref}>{verse.ref}</Text>

      <Card style={{ marginTop: space(3) }}>
        <Text style={styles.verseText}>
          {words.map((w, i) => (
            <Text key={i}>
              <Text style={hidden(hide, i) ? styles.hidden : undefined}>{mask(w, hide, i)}</Text>
              {i < words.length - 1 ? ' ' : ''}
            </Text>
          ))}
        </Text>
        <View style={styles.hideRow}>
          {HIDE_LABELS.map((l, i) => (
            <Pressable key={l} onPress={() => setHide(i)} style={[styles.hideBtn, hide === i && styles.hideBtnOn]}>
              <Text style={[styles.hideText, hide === i && { color: '#fff' }]}>{l}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Button
        testID="explain"
        title="📖 이 구절은 어떤 뜻일까요?"
        sub="배경 · 의미 · 묵상"
        kind="ghost"
        style={{ marginBottom: space(3) }}
        onPress={() => router.push({ pathname: '/explain', params: { verseId: verse.id } })}
      />

      {verse.status === 'due' ? (
        <Card style={{ borderColor: colors.danger }}>
          <Label style={{ color: colors.danger }}>복습할 때예요!</Label>
          <Body style={{ marginBottom: space(3) }}>
            복습에 성공하면 +3P, 다음 복습 간격이 늘어나요. 실패하면 처음 간격부터 다시 시작해요.
          </Body>
          <Button title={`복습하기 (${MODE_LABEL[verse.certifyMode]})`} onPress={() => go(verse.certifyMode, 'review')} />
        </Card>
      ) : null}

      {verse.status === 'new' ? (
        <Card style={{ borderColor: colors.gold }}>
          <Label style={{ color: colors.gold }}>암송 인증 · 성공 시 +10P</Label>
          <Body style={{ marginBottom: space(3) }}>
            본문 없이 제한 시간 안에 암송해요. 인증 중 화면을 벗어나면 실패해요.
          </Body>
          <View style={{ gap: space(2) }}>
            {certModes.map((m) => (
              <Button
                key={m}
                testID={`certify-${m}`}
                title={`${MODE_LABEL[m]}로 인증`}
                sub={`제한 시간 ${timeLimitSec(m, verse.text, me.level)}초`}
                kind={m === verse.certifyMode ? 'gold' : 'ghost'}
                onPress={() => go(m, 'certify')}
              />
            ))}
          </View>
        </Card>
      ) : null}

      {verse.status === 'memorized' && verse.dueAt ? (
        <Card>
          <Body>
            ✓ 암송 완료 · 다음 복습: {new Date(verse.dueAt).toLocaleDateString('ko-KR')} (복습 단계 {verse.stage + 1})
          </Body>
        </Card>
      ) : null}

      {verse.status === 'locked' ? (
        <Card style={{ alignItems: 'center' }}>
          <Body style={{ textAlign: 'center' }}>
            🔒 Level {verse.tier}이 되면 이 구절을 연습하고 인증할 수 있어요.{'\n'}지금은 본문을 미리 읽어 볼 수 있어요.
          </Body>
        </Card>
      ) : (
      <Card>
        <Label>연습하기 · 시간 제한 없음, 포인트 없음</Label>
        <View style={{ gap: space(2) }}>
          {MODES.map((m) => (
            <Button key={m} testID={`practice-${m}`} title={MODE_LABEL[m]} kind="secondary" onPress={() => go(m, 'practice')} />
          ))}
          {!VOICE_OK ? (
            <Body style={{ color: colors.inkSoft, fontSize: 13 }}>
              🎙️ 음성 암송은 설치형 앱 또는 크롬 브라우저에서 이용할 수 있어요.
            </Body>
          ) : null}
        </View>
      </Card>
      )}

      <Body style={{ color: colors.inkSoft, textAlign: 'center' }}>
        시도 {verse.attempts}회 · 최고 정확도 {Math.round(verse.bestAccuracy * 100)}%
      </Body>
    </Screen>
  );
}

function hidden(level: number, i: number) {
  return level === 3 || (level === 1 && i % 2 === 1) || level === 2;
}

function mask(word: string, level: number, i: number) {
  const chars = Array.from(word);
  if (level === 0 || (level === 1 && i % 2 === 0)) return word;
  if (level === 2) return chars[0] + '○'.repeat(chars.length - 1);
  return '○'.repeat(chars.length);
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  topic: { fontSize: 13, color: colors.gold, fontWeight: '700' },
  ref: { fontSize: 28, fontWeight: '900', color: colors.ink, marginTop: space(2), letterSpacing: -0.5 },
  verseText: { fontSize: 19, lineHeight: 32, color: colors.ink },
  hidden: { color: colors.inkSoft },
  hideRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(4) },
  hideBtn: {
    paddingHorizontal: space(3),
    paddingVertical: space(1) + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
  },
  hideBtnOn: { backgroundColor: colors.primary },
  hideText: { fontSize: 12, fontWeight: '700', color: colors.inkSoft },
});
