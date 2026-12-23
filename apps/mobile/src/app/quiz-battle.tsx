import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { BATTLE, QUIZ_BATTLE } from '@bm/core';
import { Body, Button, Card, Label, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';

/** 퀴즈 대결 입구: 상대 찾기, 방 만들기, 코드로 입장 */
export default function QuizBattle() {
  const [code, setCode] = useState('');
  const [history, setHistory] = useState<Awaited<ReturnType<typeof api.quizBattles>>>([]);

  useFocusEffect(
    useCallback(() => {
      api.quizBattles().then(setHistory).catch(() => undefined);
    }, []),
  );

  const go = (params: Record<string, string>) =>
    router.push({ pathname: '/battle-match', params: { game: 'quiz', ...params } });
  const { points } = QUIZ_BATTLE;

  return (
    <Screen edges={['bottom']}>
      <Card>
        <Label>🤺 랜덤 1:1 대결</Label>
        <Body style={styles.sub}>퀴즈 실력이 비슷한 상대와 자동으로 매칭돼요.</Body>
        <Button title="상대 찾기" onPress={() => go({ action: 'random' })} testID="quiz-battle-random" />
      </Card>

      <Card>
        <Label>👥 친구·팀 대결 방 만들기</Label>
        <Body style={styles.sub}>방 코드를 공유해 가족, 셀 모임과 겨뤄요.</Body>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          {BATTLE.teamSizes.map((n) => (
            <Button
              key={n}
              title={`${n}:${n}`}
              kind="secondary"
              onPress={() => go({ action: 'create', teamSize: String(n) })}
              style={{ flex: 1 }}
              testID={`quiz-battle-create-${n}`}
            />
          ))}
        </View>
      </Card>

      <Card>
        <Label>🔑 방 코드로 입장</Label>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            placeholder="6자리 코드"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            style={styles.codeInput}
            testID="quiz-battle-code"
          />
          <Button
            title="입장"
            disabled={code.length !== 6}
            onPress={() => go({ action: 'join', code })}
            testID="quiz-battle-join"
            style={{ width: 84 }}
          />
        </View>
      </Card>

      <Card>
        <Label>퀴즈 대결 규칙</Label>
        <Body>• 레벨에 상관없이 누구나 할 수 있고, 거는 점수가 없어요</Body>
        <Body>• 같은 문제를 동시에 받아 먼저 맞히면 1점. 틀리면 그 문제는 다시 답할 수 없어요</Body>
        <Body>• 팀 대결은 맞힌 사람이 많은 팀이 1점 (같으면 가장 빨리 맞힌 팀)</Body>
        <Body>
          • {QUIZ_BATTLE.maxRounds}문제 {QUIZ_BATTLE.roundsToWin}선승. 이기면 {points.win}점, 비기면 {points.draw}점, 져도{' '}
          {points.lose}점 (하루 {QUIZ_BATTLE.rewardedPerDay}번까지)
        </Body>
        <Body style={{ color: colors.danger }}>• 화면 이탈·스크린샷·연결 끊김은 즉시 몰수패</Body>
      </Card>

      {history.length ? <Label style={{ marginTop: space(2) }}>최근 퀴즈 대결</Label> : null}
      {history.map((h) => {
        const result = h.winner === null ? '무' : h.winner === h.team ? '승' : '패';
        const color = result === '승' ? colors.success : result === '패' ? colors.danger : colors.inkSoft;
        return (
          <View key={h.id} style={styles.histRow}>
            <Text style={[styles.histResult, { color }]}>{result}</Text>
            <Body style={{ flex: 1 }}>
              {h.teamSize}:{h.teamSize} · {h.team === 'A' ? `${h.scoreA}:${h.scoreB}` : `${h.scoreB}:${h.scoreA}`}
              {h.endReason === 'forfeit' ? ' (몰수)' : ''}
            </Body>
            <Text style={{ fontWeight: '800', color }}>+{h.pointsDelta}점</Text>
          </View>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sub: { color: colors.inkSoft, marginBottom: space(3) },
  codeInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(3),
    fontSize: 18,
    letterSpacing: 2,
    color: colors.ink,
  },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space(3),
    marginBottom: space(2),
  },
  histResult: { fontSize: 18, fontWeight: '900', width: 24, textAlign: 'center' },
});
