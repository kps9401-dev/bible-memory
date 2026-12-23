import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { QUIZ, QUIZ_DIFFICULTY, type QuizKind } from '@bm/core';
import { Body, Button, Card, ErrorBox, Label, Loading, ProgressBar, Screen, Title } from '@/components/ui';
import { api, type QuizSummary } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

export default function Quiz() {
  const me = useMe();
  const [data, setData] = useState<QuizSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .quiz()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, []);
  useFocusEffect(load);

  if (error && !data) {
    return (
      <Screen>
        <Title>성경퀴즈</Title>
        <ErrorBox message={error} onRetry={load} />
      </Screen>
    );
  }
  if (!data) return <Loading />;

  const play = (kind: QuizKind, category?: string) =>
    router.push({ pathname: '/quiz-play', params: category ? { kind, category } : { kind } });
  const { daily, next, king } = data;

  return (
    <Screen>
      <Title sub="문제를 풀며 말씀을 더 깊이 알아 가요">성경퀴즈</Title>

      {/* 퀴즈 레벨 */}
      <View style={styles.levelCard}>
        <View style={styles.rowBetween}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.small}>퀴즈 레벨 {data.level}</Text>
            <Text style={styles.level} testID="quiz-level">
              {data.title}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.small}>{data.rank ? `퀴즈 점수 · 전체 ${data.rank}위` : '퀴즈 점수'}</Text>
            <Text style={styles.score} testID="quiz-score">
              {data.score.toLocaleString()}점
            </Text>
          </View>
        </View>
        {next ? (
          <View style={{ marginTop: space(4) }}>
            <Text style={[styles.small, { marginBottom: space(2) }]}>
              레벨 {next.level} {next.title}까지 {(next.score - data.score).toLocaleString()}점
            </Text>
            <ProgressBar value={(data.score - data.levelScore) / (next.score - data.levelScore)} />
          </View>
        ) : (
          <Text style={[styles.small, { marginTop: space(3) }]}>👑 최고 레벨이에요!</Text>
        )}
      </View>

      {/* 오늘의 퀴즈 */}
      <Card style={{ borderColor: colors.gold, backgroundColor: colors.goldSoft }}>
        <Text style={styles.cardTitle}>🌅 오늘의 퀴즈</Text>
        <Body style={{ marginBottom: space(3) }}>
          {daily.status === 'done'
            ? `오늘 ${daily.total}문제 중 ${daily.correct}문제를 맞혀 ${daily.score}점을 얻었어요. 내일 새 문제가 나와요.`
            : `모두가 같은 ${daily.total}문제를 하루 한 번 풀어요. 끝까지 풀면 +${QUIZ.dailyComplete}점, 다 맞히면 +${QUIZ.dailyPerfect}점 더!`}
        </Body>
        {daily.status === 'done' ? null : (
          <Button
            title={daily.status === 'playing' ? '이어서 풀기' : '도전하기'}
            kind="gold"
            onPress={() => play('daily')}
            testID="quiz-daily"
          />
        )}
      </Card>

      {/* 내 레벨 퀴즈 */}
      <Card>
        <Text style={styles.cardTitle}>🎯 내 레벨 퀴즈</Text>
        <Body style={styles.sub}>레벨에 맞는 {QUIZ.questions}문제. 레벨이 오를수록 어려운 문제가 나와요.</Body>
        <Button title="시작하기" onPress={() => play('level')} testID="quiz-level-start" />
      </Card>

      {/* 대결 · 순위 */}
      <LinkCard
        icon="⚔️"
        title="퀴즈 대결"
        text={`1:1 · 팀으로 먼저 맞히기! ${data.wins}승 ${data.losses}패 · 레이팅 ${data.rating}`}
        onPress={() => router.push('/quiz-battle')}
        testID="quiz-battle"
      />
      <LinkCard
        icon="👑"
        title="퀴즈왕 순위"
        text={
          king
            ? king.id === me.id
              ? `지금 퀴즈왕은 나! 최근 7일 ${king.score.toLocaleString()}점`
              : `지금 퀴즈왕은 ${king.nickname}님 (최근 7일 ${king.score.toLocaleString()}점)`
            : '아직 퀴즈왕이 없어요. 첫 퀴즈왕이 되어 보세요!'
        }
        onPress={() => router.push('/quiz-ranking')}
        testID="quiz-ranking"
      />
      <LinkCard
        icon="📝"
        title="오답 노트"
        text={
          data.wrongNotes
            ? `틀린 문제 ${data.wrongNotes}개. 다시 맞히면 노트에서 지워져요.`
            : '틀린 문제가 여기에 모여요. 지금은 비어 있어요.'
        }
        disabled={!data.wrongNotes}
        onPress={() => play('review')}
        testID="quiz-review"
      />

      {/* 주제별 */}
      <Label style={{ marginTop: space(2) }}>주제별 퀴즈</Label>
      <View style={styles.grid}>
        {data.categories.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            testID={`quiz-cat-${c.id}`}
            onPress={() => play('category', c.id)}
            style={({ pressed }) => [styles.cat, pressed && { opacity: 0.8 }]}>
            <Text style={{ fontSize: 24 }}>{c.icon}</Text>
            <Text style={styles.catTitle}>{c.label}</Text>
            <Text style={styles.catSub}>
              {c.solved} / {c.total} 맞힘
            </Text>
            <ProgressBar value={c.solved / c.total} />
          </Pressable>
        ))}
      </View>

      <Card style={{ marginTop: space(3) }}>
        <Label>난이도와 제한 시간</Label>
        {Object.values(QUIZ_DIFFICULTY).map((d) => (
          <Body key={d.label}>
            • {d.label}: {d.seconds}초 · {d.points}점
          </Body>
        ))}
        <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
          긴 문제는 읽을 시간을 조금 더 드려요. 처음 보는 문제를 빨리 맞히면 점수가 최대 50% 늘고, 틀렸던 문제는 절반, 이미 맞힌
          문제는 {QUIZ.repeatPoints}점이에요. 푸는 중에 화면을 벗어나면 그 문제는 오답이 돼요.
        </Body>
      </Card>
    </Screen>
  );
}

function LinkCard({
  icon,
  title,
  text,
  onPress,
  disabled,
  testID,
}: {
  icon: string;
  title: string;
  text: string;
  onPress: () => void;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} testID={testID}>
      <Card style={[styles.linkCard, disabled && { opacity: 0.6 }]}>
        <Text style={{ fontSize: 28 }}>{icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Body style={{ color: colors.inkSoft }}>{text}</Body>
        </View>
        {disabled ? null : <Text style={styles.chevron}>›</Text>}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  levelCard: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space(5), marginBottom: space(3) },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(3) },
  small: { color: '#C9D3EA', fontSize: 13, fontWeight: '600' },
  level: { color: '#fff', fontSize: 26, fontWeight: '900', letterSpacing: -0.5 },
  score: { color: '#F2D59A', fontSize: 24, fontWeight: '900' },
  cardTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, marginBottom: 2 },
  sub: { color: colors.inkSoft, marginBottom: space(3) },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  chevron: { fontSize: 24, color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  cat: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space(3),
  },
  catTitle: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: space(1) },
  catSub: { fontSize: 12, color: colors.inkSoft, marginBottom: space(2) },
});
