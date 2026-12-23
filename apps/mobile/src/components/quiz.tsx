// 성경퀴즈 화면들이 함께 쓰는 부품: 보기 버튼, 난이도 표시, 정답 해설
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { QUIZ_DIFFICULTY, type QuizDifficulty } from '@bm/core';
import { Body, Button, Pill } from '@/components/ui';
import type { QuizReveal as Reveal } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';

const DIFFICULTY_COLOR: Record<QuizDifficulty, { fg: string; bg: string }> = {
  1: { fg: colors.success, bg: colors.successSoft },
  2: { fg: colors.primary, bg: colors.primarySoft },
  3: { fg: '#8A6110', bg: colors.goldSoft },
  4: { fg: colors.danger, bg: colors.dangerSoft },
};

export function DifficultyPill({ difficulty }: { difficulty: QuizDifficulty }) {
  const c = DIFFICULTY_COLOR[difficulty];
  return <Pill text={QUIZ_DIFFICULTY[difficulty].label} color={c.fg} bg={c.bg} />;
}

/** 보기 버튼. answer가 있으면 정답과 내가 고른 오답을 색과 기호로 표시한다. */
export function Choices({
  choices,
  picked,
  answer = null,
  disabled,
  onPick,
}: {
  choices: string[];
  picked: number | null;
  answer?: number | null;
  disabled: boolean;
  onPick: (index: number) => void;
}) {
  const ox = choices.length === 2;
  return (
    <View style={[styles.choices, ox && { flexDirection: 'row' }]}>
      {choices.map((c, i) => {
        const right = answer === i;
        const wrong = answer !== null && picked === i && !right;
        return (
          <Pressable
            key={c}
            testID={`choice-${i}`}
            accessibilityRole="button"
            accessibilityLabel={ox ? (c === 'O' ? '맞다' : '아니다') : c}
            disabled={disabled}
            onPress={() => onPick(i)}
            style={({ pressed }) => [
              styles.choice,
              ox && styles.ox,
              pressed && { backgroundColor: colors.primarySoft },
              answer === null && picked === i && { borderColor: colors.primary, backgroundColor: colors.primarySoft },
              right && { borderColor: colors.success, backgroundColor: colors.successSoft },
              wrong && { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
            ]}>
            <Text style={[styles.choiceText, ox && styles.oxText]}>{c}</Text>
            {right ? <Text style={[styles.mark, { color: colors.success }]}>✓</Text> : null}
            {wrong ? <Text style={[styles.mark, { color: colors.danger }]}>✗</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** 정답과 근거 구절. memorize를 켜면 암송 구절일 때 암송 화면으로 가는 버튼을 보여 준다. */
export function QuizReveal({ r, memorize }: { r: Reveal; memorize?: boolean }) {
  const id = r.memorizeId;
  return (
    <View>
      <Text style={styles.answer} testID="quiz-answer">
        정답: {r.answer}
      </Text>
      {r.note ? <Body style={{ marginTop: space(2) }}>{r.note}</Body> : null}
      {r.text ? (
        <View style={styles.verse}>
          <Text style={styles.ref}>{r.ref}</Text>
          <Body>{r.text}</Body>
        </View>
      ) : null}
      {memorize && id ? (
        <Button
          title="📖 이 말씀 암송하러 가기"
          kind="secondary"
          onPress={() => router.push({ pathname: '/verse/[id]', params: { id } })}
          style={{ marginTop: space(3) }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  choices: { gap: space(2), marginBottom: space(3) },
  choice: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
  },
  choiceText: { fontSize: 17, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  ox: { flex: 1, minHeight: 120, justifyContent: 'center', gap: space(2) },
  oxText: { fontSize: 56, fontWeight: '900' },
  mark: { fontSize: 20, fontWeight: '900', marginLeft: space(2) },
  answer: { fontSize: 18, fontWeight: '800', color: colors.ink },
  verse: { backgroundColor: colors.bg, borderRadius: radius.sm, padding: space(3), marginTop: space(3) },
  ref: { fontSize: 13, fontWeight: '800', color: colors.gold, marginBottom: space(1) },
});
