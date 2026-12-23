// 성경퀴즈 풀기: 문제 → 정답·해설 → 다음 문제 → 결과. 채점과 시간은 서버가 판정한다.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { QUIZ_CATEGORIES, QUIZ_DIFFICULTY, type QuizKind } from '@bm/core';
import { Timer, useCountdown } from '@/components/drill';
import { Choices, DifficultyPill, QuizReveal } from '@/components/quiz';
import { Body, Button, Card, ErrorBox, Loading, ProgressBar, Screen } from '@/components/ui';
import { api, type QuizAnswer, type QuizQuestion, type QuizResult } from '@/lib/api';
import { useStrictScreen } from '@/lib/anticheat';
import { colors, space } from '@/constants/theme';

const KIND_LABEL: Record<QuizKind, string> = {
  daily: '오늘의 퀴즈',
  level: '내 레벨 퀴즈',
  category: '주제별 퀴즈',
  review: '오답 노트',
};

const OUTCOME: Record<QuizAnswer['outcome'], string> = {
  correct: '정답이에요! 🎉',
  wrong: '아쉬워요, 오답이에요',
  timeout: '시간이 끝났어요',
  left_screen: '화면을 벗어나 오답으로 처리됐어요',
};

export default function QuizPlay() {
  const { kind, category } = useLocalSearchParams<{ kind: QuizKind; category?: string }>();
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [question, setQuestion] = useState<QuizQuestion | null>(null);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const next = useCallback(async (id: number) => {
    setError(null);
    try {
      const r = await api.nextQuiz(id);
      if (r.done) setResult(r.result);
      else setQuestion(r.question);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const start = useCallback(
    async (k: QuizKind) => {
      setError(null);
      setResult(null);
      setQuestion(null);
      setSessionId(null);
      try {
        const s = await api.startQuiz(k, category);
        setSessionId(s.sessionId);
        await next(s.sessionId);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [category, next],
  );

  // 같은 종류로 두 번 시작하지 않게 한다 (개발 모드의 이중 실행 포함)
  const startedKind = useRef<QuizKind | null>(null);
  useEffect(() => {
    if (startedKind.current === kind) return;
    startedKind.current = kind;
    start(kind);
  }, [kind, start]);

  if (error) {
    return (
      <Screen edges={['bottom']}>
        <ErrorBox message={error} onRetry={() => (sessionId ? next(sessionId) : start(kind))} />
        <Button title="돌아가기" kind="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (result) {
    return <Result result={result} onAgain={() => start(kind)} onReview={() => router.setParams({ kind: 'review' })} />;
  }
  if (!question || !sessionId) return <Loading />;

  const label = kind === 'category' ? QUIZ_CATEGORIES.find((c) => c.id === category)?.label : KIND_LABEL[kind];
  return (
    <Question
      key={`${sessionId}-${question.n}-${question.serverNow}`}
      sessionId={sessionId}
      q={question}
      label={label ?? KIND_LABEL[kind]}
      onNext={(r) => (r ? setResult(r) : next(sessionId))}
    />
  );
}

function Question({
  sessionId,
  q,
  label,
  onNext,
}: {
  sessionId: number;
  q: QuizQuestion;
  label: string;
  onNext: (result: QuizResult | null) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [answer, setAnswer] = useState<QuizAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const sent = useRef(false);

  const submit = useCallback(
    async (choice: number | null, reason?: 'left_screen') => {
      if (sent.current) return;
      sent.current = true;
      setPicked(choice);
      setError(null);
      try {
        setAnswer(await api.answerQuiz(sessionId, q.n, choice, reason));
      } catch (e) {
        // 연결이 끊겨 답을 못 보냈으면 다시 고를 수 있게 한다
        sent.current = false;
        setPicked(null);
        setError((e as Error).message);
      }
    },
    [sessionId, q.n],
  );

  const remaining = useCountdown(q.deadlineAt, q.serverNow, !answer && !error);
  useEffect(() => {
    if (remaining !== null && remaining <= 0 && !error) submit(null);
  }, [remaining, error, submit]);
  useStrictScreen(!answer, () => submit(null, 'left_screen'));

  const good = answer?.outcome === 'correct';
  return (
    <Screen edges={['bottom']}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.kind}>{label}</Text>
          <Text style={styles.count} testID="quiz-count">
            {q.n} / {q.total}
          </Text>
        </View>
        {remaining !== null && !answer ? <Timer ms={remaining} total={q.timeLimitSec * 1000} /> : null}
      </View>
      <ProgressBar value={(q.n - (answer ? 0 : 1)) / q.total} />

      <View style={styles.meta}>
        <DifficultyPill difficulty={q.difficulty} />
        <Text style={styles.metaText}>
          제한 {q.timeLimitSec}초 · {QUIZ_DIFFICULTY[q.difficulty].points}점
        </Text>
      </View>
      <Text style={styles.question} testID="quiz-question">
        {q.question}
      </Text>

      <Choices
        choices={q.choices}
        picked={picked}
        answer={answer?.answerIndex ?? null}
        disabled={picked !== null || !!answer}
        onPick={(i) => submit(i)}
      />

      {error ? <ErrorBox message={error} onRetry={() => onNext(null)} /> : null}

      {answer ? (
        <>
          <Card style={{ borderColor: good ? colors.success : colors.danger }}>
            <View style={styles.outcomeRow}>
              <Text style={[styles.outcome, { color: good ? colors.success : colors.danger }]} testID="quiz-outcome">
                {OUTCOME[answer.outcome]}
              </Text>
              {answer.points ? <Text style={styles.points}>+{answer.points}점</Text> : null}
            </View>
            <QuizReveal r={answer} memorize />
          </Card>
          {answer.levelUp ? (
            <Card style={{ backgroundColor: colors.goldSoft, borderColor: colors.gold, alignItems: 'center' }}>
              <Text style={styles.levelUp} testID="quiz-levelup">
                🎊 레벨 {answer.levelUp.level} {answer.levelUp.title} 달성!
              </Text>
            </Card>
          ) : null}
          <Button
            title={answer.result ? '결과 보기' : '다음 문제'}
            loading={moving}
            onPress={() => {
              setMoving(true);
              onNext(answer.result);
            }}
            testID="quiz-next"
          />
        </>
      ) : null}
    </Screen>
  );
}

function Result({ result, onAgain, onReview }: { result: QuizResult; onAgain: () => void; onReview: () => void }) {
  const { correct, total, me } = result;
  const ratio = correct / total;
  return (
    <Screen edges={['bottom']}>
      <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
        <Text style={{ fontSize: 56 }}>{ratio === 1 ? '👑' : ratio >= 0.7 ? '🎉' : ratio >= 0.4 ? '🙂' : '🌱'}</Text>
        <Text style={styles.big} testID="quiz-result">
          {total}문제 중 {correct}문제 정답
        </Text>
        <Text style={styles.total}>+{result.score}점</Text>
        {result.bonus ? <Body style={{ color: colors.inkSoft }}>오늘의 퀴즈 보너스 {result.bonus}점 포함</Body> : null}
        <Body style={{ color: colors.inkSoft, marginTop: space(3), textAlign: 'center' }}>
          레벨 {me.level} {me.title} · 누적 {me.score.toLocaleString()}점{me.rank ? ` · 전체 ${me.rank}위` : ''}
        </Body>
      </Card>
      {result.kind === 'daily' || (result.kind === 'review' && !me.wrongNotes) ? null : (
        <Button title="한 판 더" onPress={onAgain} testID="quiz-again" />
      )}
      {me.wrongNotes && result.kind !== 'review' ? (
        <Button
          title={`오답 노트 풀기 (${me.wrongNotes})`}
          kind="secondary"
          onPress={onReview}
          style={{ marginTop: space(2) }}
        />
      ) : null}
      <Button title="퀴즈왕 순위 보기" kind="gold" onPress={() => router.replace('/quiz-ranking')} style={{ marginTop: space(2) }} />
      <Button title="나가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} testID="quiz-exit" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: space(3) },
  kind: { fontSize: 13, fontWeight: '700', color: colors.gold },
  count: { fontSize: 22, fontWeight: '900', color: colors.ink },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(4) },
  metaText: { fontSize: 13, color: colors.inkSoft, fontWeight: '600' },
  question: { fontSize: 22, lineHeight: 33, fontWeight: '800', color: colors.ink, marginTop: space(3), marginBottom: space(5) },
  outcomeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(2) },
  outcome: { fontSize: 17, fontWeight: '900', flexShrink: 1 },
  points: { fontSize: 20, fontWeight: '900', color: colors.gold },
  levelUp: { fontSize: 18, fontWeight: '900', color: colors.ink },
  big: { fontSize: 24, fontWeight: '900', color: colors.ink, marginTop: space(2), textAlign: 'center' },
  total: { fontSize: 32, fontWeight: '900', color: colors.gold, marginTop: space(2) },
});
